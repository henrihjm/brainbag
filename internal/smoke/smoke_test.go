package smoke

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/mcp"
	"github.com/henrihjm/brainbag/internal/mcp/mcptest"
	"github.com/henrihjm/brainbag/internal/wiring"
)

// recordingSpawner records the argv and env it was called with and serves a
// scripted fake server over pipes. The fake server runs in its own
// goroutine, so recorded state is mutex-guarded.
type recordingSpawner struct {
	mu          sync.Mutex
	argv        []string
	env         []string
	spawnErr    error
	searchTexts []string // scripted search_notes texts, popped per call
	writeReq    *mcptest.Request
}

func (r *recordingSpawner) spawner() Spawner {
	return spawnerFunc(func(argv []string, extraEnv []string) (*mcp.Client, error) {
		r.mu.Lock()
		r.argv, r.env = argv, extraEnv
		spawnErr := r.spawnErr
		r.mu.Unlock()
		if spawnErr != nil {
			return nil, spawnErr
		}
		client, _ := mcptest.NewClient(r.handler())
		return client, nil
	})
}

func (r *recordingSpawner) handler() mcptest.Handler {
	return func(line string, respond func(string)) {
		req := mcptest.ParseRequest(line)
		switch {
		case req.Method == "initialize":
			respond(mcptest.Respond(req, `{"protocolVersion":"2024-11-05","serverInfo":{"name":"Fake Memory","version":"1.2.3"}}`))
		case req.Method == "tools/call" && req.Tool == "write_note":
			r.mu.Lock()
			r.writeReq = &req
			r.mu.Unlock()
			respond(mcptest.RespondText(req, "note created"))
		case req.Method == "tools/call" && req.Tool == "search_notes":
			query, _ := req.Arguments["query"].(string)
			r.mu.Lock()
			var next string
			if len(r.searchTexts) > 0 {
				next = r.searchTexts[0]
				r.searchTexts = r.searchTexts[1:]
			}
			r.mu.Unlock()
			switch next {
			case "": // nothing scripted: stay silent (timeout paths)
			case "<echo-query-miss>":
				// Model 0.23.2's real miss wording, which echoes the query.
				respond(mcptest.RespondText(req, "No results found for '"+query+"' in project 'main'. Try broader terms."))
			case "<echo-query-hit>":
				// A hit mentions the token, which rides inside the query.
				respond(mcptest.RespondText(req, "found marker '"+query+"' in smoke/brainbag-smoke-marker.md"))
			default:
				respond(mcptest.RespondText(req, next))
			}
		}
	}
}

func (r *recordingSpawner) snapshot() (argv, env []string, writeReq *mcptest.Request) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.argv, r.env, r.writeReq
}

type spawnerFunc func(argv []string, extraEnv []string) (*mcp.Client, error)

func (f spawnerFunc) Spawn(argv []string, extraEnv []string) (*mcp.Client, error) {
	return f(argv, extraEnv)
}

func TestRunHappyPath(t *testing.T) {
	rs := &recordingSpawner{searchTexts: []string{"<echo-query-miss>", "<echo-query-hit>"}}

	res, err := Run(context.Background(), rs.spawner(), Options{BasicMemoryVersion: "9.9.9", Timeout: 10 * time.Second})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.ServerInfo.Name != "Fake Memory" {
		t.Fatalf("serverInfo = %+v, want Fake Memory", res.ServerInfo)
	}

	// Argv: exactly the pinned server command for the requested version.
	argv, env, writeReq := rs.snapshot()
	wantArgv := wiring.ServerCommand("9.9.9")
	if strings.Join(argv, " ") != strings.Join(wantArgv, " ") {
		t.Fatalf("argv = %v, want %v", argv, wantArgv)
	}
	if !contains(argv, "--prerelease=allow") {
		t.Fatalf("argv missing --prerelease=allow: %v", argv)
	}
	if !contains(argv, "basic-memory==9.9.9") {
		t.Fatalf("argv missing pinned version: %v", argv)
	}

	// Env: the two isolation overrides, both under one temp parent.
	if len(env) != 2 {
		t.Fatalf("extra env = %v, want exactly the two isolation overrides", env)
	}
	if !strings.HasPrefix(env[0], "BASIC_MEMORY_CONFIG_DIR=") || !strings.HasPrefix(env[1], "BASIC_MEMORY_HOME=") {
		t.Fatalf("unexpected isolation env: %v", env)
	}
	configDir := strings.TrimPrefix(env[0], "BASIC_MEMORY_CONFIG_DIR=")
	homeDir := strings.TrimPrefix(env[1], "BASIC_MEMORY_HOME=")
	if filepath.Dir(configDir) != filepath.Dir(homeDir) {
		t.Fatalf("isolation overrides point at different parents: %v", env)
	}
	if filepath.Base(configDir) != "config" || filepath.Base(homeDir) != "store" {
		t.Fatalf("unexpected isolation layout: %v", env)
	}
	if res.ContextDir != filepath.Dir(configDir) {
		t.Fatalf("context dir %s does not match env %v", res.ContextDir, env)
	}

	// Recall: the marker note carried the unique token; a hit came from
	// search (the first scripted response was a miss, so retry worked).
	if res.RecallToken == "" || !strings.HasPrefix(res.RecallToken, "brainbag-smoke-") {
		t.Fatalf("recall token = %q, want brainbag-smoke-*", res.RecallToken)
	}
	if writeReq == nil {
		t.Fatal("write_note was never called")
	}
	if writeReq.Arguments["directory"] != "smoke" {
		t.Fatalf("write_note directory = %v, want smoke", writeReq.Arguments["directory"])
	}
	content, _ := writeReq.Arguments["content"].(string)
	if !strings.Contains(content, res.RecallToken) {
		t.Fatalf("write_note content %q missing token %q", content, res.RecallToken)
	}
	if !strings.Contains(res.RecallSnippet, "found marker") {
		t.Fatalf("recall snippet = %q, want the scripted hit", res.RecallSnippet)
	}

	// Cleanup: the disposable context is gone.
	if _, statErr := os.Stat(res.ContextDir); !os.IsNotExist(statErr) {
		t.Fatalf("disposable context %s was not removed (stat err: %v)", res.ContextDir, statErr)
	}
}

func TestRunRecallFailure(t *testing.T) {
	rs := &recordingSpawner{searchTexts: []string{
		"<echo-query-miss>", "<echo-query-miss>", "<echo-query-miss>",
		"<echo-query-miss>", "<echo-query-miss>",
	}}

	if _, err := Run(context.Background(), rs.spawner(), Options{BasicMemoryVersion: "9.9.9", Timeout: 15 * time.Second}); err == nil {
		t.Fatal("expected recall failure when search never hits")
	} else if !strings.Contains(err.Error(), "recall check failed") {
		t.Fatalf("expected recall failure error, got %v", err)
	}
}

func TestRunHandshakeTimeout(t *testing.T) {
	hung := spawnerFunc(func(argv []string, extraEnv []string) (*mcp.Client, error) {
		client, _ := mcptest.NewClient(func(line string, respond func(string)) {
			// Never responds: handshake must time out, not hang.
		})
		return client, nil
	})

	res, err := Run(context.Background(), hung, Options{BasicMemoryVersion: "9.9.9", Timeout: 200 * time.Millisecond})
	if err == nil || !strings.Contains(err.Error(), "handshake") {
		t.Fatalf("expected handshake timeout error, got %v", err)
	}
	if _, statErr := os.Stat(res.ContextDir); !os.IsNotExist(statErr) {
		t.Fatalf("disposable context %s was not removed after failure", res.ContextDir)
	}
}

func TestRunSpawnFailure(t *testing.T) {
	rs := &recordingSpawner{spawnErr: errors.New("uvx exploded")}
	if _, err := Run(context.Background(), rs.spawner(), Options{BasicMemoryVersion: "9.9.9"}); err == nil {
		t.Fatal("expected spawn failure to surface")
	}
}

func TestRunDefaults(t *testing.T) {
	// The default run targets the fallback version; a failing spawner keeps
	// the test fast while still recording the argv.
	var gotArgv []string
	fail := spawnerFunc(func(argv []string, extraEnv []string) (*mcp.Client, error) {
		gotArgv = argv
		return nil, errors.New("stop here")
	})
	if _, err := Run(context.Background(), fail, Options{}); err == nil {
		t.Fatal("expected the failing spawner's error")
	}
	if !contains(gotArgv, "basic-memory=="+FallbackBasicMemoryVersion) {
		t.Fatalf("default version not used, argv = %v", gotArgv)
	}
}

func TestIsGenuineHit(t *testing.T) {
	const token = "brainbag-smoke-ab12"
	cases := []struct {
		name     string
		response string
		want     bool
	}{
		{"genuine hit", "1 result for " + token + ": smoke/brainbag-smoke-marker.md", true},
		{"miss echoes the query", "No results found for '" + token + "' in project 'main'.", false},
		{"case-insensitive miss wording", "no results found for anything", false},
		{"empty", "", false},
	}
	for _, tc := range cases {
		if got := isGenuineHit(tc.response, token); got != tc.want {
			t.Fatalf("%s: isGenuineHit = %v, want %v", tc.name, got, tc.want)
		}
	}
}

func contains(haystack []string, needle string) bool {
	for _, s := range haystack {
		if s == needle {
			return true
		}
	}
	return false
}
