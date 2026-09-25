package cli_test

import (
	"strings"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/cli"
	"github.com/henrihjm/brainbag/internal/mcp"
	"github.com/henrihjm/brainbag/internal/mcp/mcptest"
	"github.com/henrihjm/brainbag/internal/smoke"
)

// spawnerFunc adapts a function to smoke.Spawner.
type spawnerFunc func(argv []string, extraEnv []string) (*mcp.Client, error)

func (f spawnerFunc) Spawn(argv []string, extraEnv []string) (*mcp.Client, error) {
	return f(argv, extraEnv)
}

// smokeSpawner adapts the mcptest fake to smoke.Spawner, recording the
// version the command resolved (read from the server command's pin segment).
func smokeSpawner(t *testing.T, pinnedVersion *string) smoke.Spawner {
	t.Helper()
	return spawnerFunc(func(argv []string, extraEnv []string) (*mcp.Client, error) {
		for _, a := range argv {
			if strings.HasPrefix(a, "basic-memory==") {
				*pinnedVersion = strings.TrimPrefix(a, "basic-memory==")
			}
		}
		client, _ := mcptest.NewClient(func(line string, respond func(string)) {
			req := mcptest.ParseRequest(line)
			switch {
			case req.Method == "initialize":
				respond(mcptest.Respond(req, `{"protocolVersion":"2024-11-05","serverInfo":{"name":"Fake Memory","version":"1.2.3"}}`))
			case req.Method == "tools/call" && req.Tool == "write_note":
				respond(mcptest.RespondText(req, "note created"))
			case req.Method == "tools/call" && req.Tool == "search_notes":
				query, _ := req.Arguments["query"].(string)
				respond(mcptest.RespondText(req, "found marker '"+query+"' in smoke/brainbag-smoke-marker.md"))
			}
		})
		return client, nil
	})
}

func TestSmokeCommandSuccess(t *testing.T) {
	isolateConfig(t)
	var pinned string
	out, err := runCLIWith(t, "dev", []cli.Option{cli.WithSpawner(smokeSpawner(t, &pinned))}, "smoke")
	if err != nil {
		t.Fatalf("smoke: %v\noutput: %s", err, out)
	}
	for _, want := range []string{"handshake OK", "recall OK", "disposable context"} {
		if !strings.Contains(out, want) {
			t.Fatalf("output missing %q:\n%s", want, out)
		}
	}
	if pinned != smoke.FallbackBasicMemoryVersion {
		t.Fatalf("resolved version = %q, want fallback %q", pinned, smoke.FallbackBasicMemoryVersion)
	}
}

func TestSmokeCommandVersionOverride(t *testing.T) {
	isolateConfig(t)
	var pinned string
	out, err := runCLIWith(t, "dev", []cli.Option{cli.WithSpawner(smokeSpawner(t, &pinned))},
		"smoke", "--basic-memory", "9.9.9")
	if err != nil {
		t.Fatalf("smoke --basic-memory: %v\noutput: %s", err, out)
	}
	if pinned != "9.9.9" {
		t.Fatalf("resolved version = %q, want flag override 9.9.9", pinned)
	}
}

// The command's context deadline must equal the --timeout flag: a short
// timeout makes the run fail fast even against a hung server.
func TestSmokeCommandTimeoutFlag(t *testing.T) {
	isolateConfig(t)
	start := time.Now()
	hung := spawnerFunc(func(argv []string, extraEnv []string) (*mcp.Client, error) {
		client, _ := mcptest.NewClient(func(line string, respond func(string)) {
			// Never responds.
		})
		return client, nil
	})
	if _, err := runCLIWith(t, "dev", []cli.Option{cli.WithSpawner(hung)},
		"smoke", "--timeout", "200ms"); err == nil || !strings.Contains(err.Error(), "handshake") {
		t.Fatalf("expected handshake timeout, got %v", err)
	}
	if d := time.Since(start); d > 5*time.Second {
		t.Fatalf("timeout flag not honored: took %s", d)
	}
}
