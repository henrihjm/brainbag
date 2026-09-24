// smoke_test.go — spec criteria 2 and 3:
//
//   - Golden smoke: build the real binary, run every non-server command
//     with --json (success AND failure paths), unmarshal stdout into the
//     envelope, assert ok + command. Runs against a hermetic environment:
//     fake uv/uvx/bm shims on PATH and an isolated HOME/BASIC_MEMORY_HOME,
//     so tests never touch the network or a real store.
//   - completion bash|zsh|fish output passes syntax checks (bash -n where
//     bash exists, structural markers otherwise) and `man` output carries
//     the full command tree (troff markers).
package cli

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/henrihjm/brainbag/internal/jsonout"
)

// moduleRoot returns the repo root (this file lives in internal/cli).
func moduleRoot(t *testing.T) string {
	t.Helper()
	_, thisFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate smoke_test.go")
	}
	return filepath.Clean(filepath.Join(filepath.Dir(thisFile), "..", ".."))
}

// buildBinary compiles the real ./cmd/brainbag binary once per test.
func buildBinary(t *testing.T) string {
	t.Helper()
	if _, err := exec.LookPath("go"); err != nil {
		t.Skip("go toolchain not on PATH")
	}
	bin := filepath.Join(t.TempDir(), "brainbag")
	cmd := exec.Command("go", "build", "-o", bin, "./cmd/brainbag")
	cmd.Dir = moduleRoot(t)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("go build: %v\n%s", err, out)
	}
	return bin
}

// fakeTools writes sh shims for uv, uvx, and bm so the smoke runs exercise
// success paths without uv, basic-memory, or the network. The bm shim
// answers every upstream surface the commands touch in 0.23.2.
func fakeTools(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	uv := `#!/bin/sh
case " $* " in
  *" tool list "*) echo "basic-memory v0.23.2"; exit 0;;
esac
echo "uv $*"
`
	bm := `#!/bin/sh
case "$1" in
  --version) echo "basic-memory 0.23.2"; exit 0;;
  status) echo '{}'; exit 0;;
  project) echo '{}'; exit 0;;
  doctor) echo "upstream doctor: ok"; exit 0;;
  import) echo "imported"; exit 0;;
  tool)
	case "$2" in
	  search-notes) echo '[{"title":"seed note","permalink":"seed-note","snippet":"body"}]'; exit 0;;
	  write-note) echo "{\"file_path\":\"$HOME/basic-memory/x.md\",\"action\":\"created\"}"; exit 0;;
	  read-note) echo "note body"; exit 0;;
	esac;;
esac
echo "unexpected bm args: $*" >&2
exit 3
`
	for name, body := range map[string]string{"uv": uv, "uvx": uv, "bm": bm} {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, []byte(body), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// smokeEnv replaces HOME, BASIC_MEMORY_HOME, and PATH in the child env so
// runs are hermetic: stores, state, and tool lookups all land in tmp.
func smokeEnv(fakebin, home string) []string {
	env := os.Environ()
	kept := env[:0]
	for _, kv := range env {
		if strings.HasPrefix(kv, "HOME=") || strings.HasPrefix(kv, "BASIC_MEMORY_HOME=") || strings.HasPrefix(kv, "PATH=") {
			continue
		}
		kept = append(kept, kv)
	}
	return append(kept,
		"HOME="+home,
		"BASIC_MEMORY_HOME="+filepath.Join(home, "basic-memory"),
		// A correctly-installed machine has ~/.local/bin on PATH (the
		// installer exports it); model that so doctor's PATH check sees a
		// healthy env.
		"PATH="+fakebin+string(os.PathListSeparator)+filepath.Join(home, ".local", "bin")+":/usr/local/bin:/usr/bin:/bin",
	)
}

// runSmoke runs the built binary with args in the hermetic env and returns
// stdout plus the exit error (nil on 0).
func runSmoke(t *testing.T, bin string, env []string, args ...string) (string, error) {
	t.Helper()
	cmd := exec.Command(bin, args...)
	cmd.Env = env
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		t.Logf("%v stderr: %s", args, stderr.String())
	}
	return string(out), err
}

// assertEnvelope unmarshals exactly one JSON envelope from stdout and
// checks ok plus command (the spec's smoke assertion).
func assertEnvelope(t *testing.T, stdout, wantCommand string, wantOK bool) {
	t.Helper()
	var env jsonout.Envelope
	if err := json.Unmarshal([]byte(strings.TrimSpace(stdout)), &env); err != nil {
		t.Fatalf("stdout is not one JSON envelope: %v\nstdout: %q", err, stdout)
	}
	if env.OK != wantOK {
		t.Errorf("envelope.ok = %v; want %v (command %s, error %+v)", env.OK, wantOK, env.Command, env.Error)
	}
	if env.Command != wantCommand {
		t.Errorf("envelope.command = %q; want %q", env.Command, wantCommand)
	}
}

// TestGoldenSmokeJSON runs every non-server operational command with --json
// and asserts the envelope contract (spec criterion 2).
func TestGoldenSmokeJSON(t *testing.T) {
	bin := buildBinary(t)
	fakebin := fakeTools(t)

	happy := []struct {
		name    string
		args    []string
		command string // expected envelope.command (leaf name)
	}{
		{"install", []string{"install", "--json"}, "install"},
		{"init", []string{"init", "--json"}, "init"},
		{"status", []string{"status", "--json"}, "status"},
		{"search", []string{"search", "seed", "--json"}, "search"},
		{"ask fallback", []string{"ask", "what do you know", "--json"}, "ask"},
		{"capture", []string{"capture", "a smoke note", "--json"}, "capture"},
		{"sync", []string{"sync", "--json"}, "sync"},
		{"import memory-json", []string{"import", "memory-json", "--json"}, "memory-json"},
	}
	for _, tc := range happy {
		t.Run(tc.name, func(t *testing.T) {
			// A fresh isolated home per command keeps runs independent
			// (e.g. sync's git init must not leak into other runs).
			runEnv := smokeEnv(fakebin, t.TempDir())
			stdout, err := runSmoke(t, bin, runEnv, tc.args...)
			if err != nil {
				t.Fatalf("%v exited non-zero: %v", tc.args, err)
			}
			assertEnvelope(t, stdout, tc.command, true)
		})
	}
}

// TestGoldenSmokeDoctorNeedsInit pins doctor's semantics: it must FAIL on a
// fresh store (that is a finding, not an error) and PASS after init — both
// through a valid envelope.
func TestGoldenSmokeDoctorNeedsInit(t *testing.T) {
	bin := buildBinary(t)
	fakebin := fakeTools(t)
	env := smokeEnv(fakebin, t.TempDir())

	// Fresh store: doctor reports the failure as an envelope, exit non-zero.
	stdout, err := runSmoke(t, bin, env, "doctor", "--json")
	if err == nil {
		t.Fatal("doctor unexpectedly succeeded on a fresh (uninitialized) store")
	}
	assertEnvelope(t, stdout, "doctor", false)

	// After init, the same checks must pass.
	stdout, err = runSmoke(t, bin, env, "init", "--json")
	if err != nil {
		t.Fatalf("init after fresh doctor: %v", err)
	}
	assertEnvelope(t, stdout, "init", true)
	stdout, err = runSmoke(t, bin, env, "doctor", "--json")
	if err != nil {
		t.Fatalf("doctor after init: %v", err)
	}
	assertEnvelope(t, stdout, "doctor", true)
}

// TestGoldenSmokeJSONFailurePaths proves failure paths still emit exactly
// one valid envelope (ok:false) and exit non-zero — no human leakage into
// JSON mode (spec criterion 2, failure half).
func TestGoldenSmokeJSONFailurePaths(t *testing.T) {
	bin := buildBinary(t)
	home := t.TempDir()
	// No fake tools: bm/uv are unresolvable, so commands must fail with a
	// clean envelope rather than stack traces or human text.

	failures := []struct {
		name    string
		args    []string
		command string
	}{
		{"search missing bm", []string{"search", "q", "--json"}, "search"},
		{"capture missing bm", []string{"capture", "note", "--json"}, "capture"},
		{"ask missing bm", []string{"ask", "question", "--json"}, "ask"},
	}
	for _, tc := range failures {
		t.Run(tc.name, func(t *testing.T) {
			stdout, err := runSmoke(t, bin, smokeEnv(t.TempDir(), home), tc.args...)
			if err == nil {
				t.Fatalf("%v unexpectedly succeeded", tc.args)
			}
			assertEnvelope(t, stdout, tc.command, false)
		})
	}
}

// TestCompletionScripts covers spec criterion 3's first half: generated
// completion scripts parse (bash -n / zsh -n / fish -n when those shells
// exist). Cobra V2 scripts resolve subcommands dynamically via `__complete`,
// so the full-tree assertion lives in TestCompleteEnumeratesCommandTree.
func TestCompletionScripts(t *testing.T) {
	bin := buildBinary(t)
	env := smokeEnv(t.TempDir(), t.TempDir())

	for _, shell := range []string{"bash", "zsh", "fish"} {
		t.Run(shell, func(t *testing.T) {
			stdout, err := runSmoke(t, bin, env, "completion", shell)
			if err != nil {
				t.Fatalf("completion %s: %v", shell, err)
			}
			if len(strings.TrimSpace(stdout)) == 0 {
				t.Fatal("empty completion script")
			}
			if !strings.Contains(stdout, "brainbag") {
				t.Errorf("completion %s never references the program name", shell)
			}
			script := filepath.Join(t.TempDir(), "completion."+shell)
			if err := os.WriteFile(script, []byte(stdout), 0o644); err != nil {
				t.Fatal(err)
			}
			if shellBin, err := exec.LookPath(shell); err == nil {
				if out, err := exec.Command(shellBin, "-n", script).CombinedOutput(); err != nil {
					t.Fatalf("completion %s failed syntax check: %v\n%s", shell, err, out)
				}
			}
		})
	}
}

// TestCompleteEnumeratesCommandTree asserts the dynamic completion backend
// lists every operational subcommand — the Cobra equivalent of "the
// generated script knows the full command tree" (spec criterion 3).
func TestCompleteEnumeratesCommandTree(t *testing.T) {
	bin := buildBinary(t)
	env := smokeEnv(t.TempDir(), t.TempDir())

	stdout, err := runSmoke(t, bin, env, "__complete", "")
	if err != nil {
		t.Fatalf("__complete: %v", err)
	}
	for _, sub := range []string{"install", "init", "doctor", "status", "search", "ask", "capture", "sync", "serve", "mcp", "import", "man"} {
		if !strings.Contains(stdout, sub) {
			t.Errorf("__complete output missing subcommand %q", sub)
		}
	}
}

// TestManPages covers spec criterion 3's second half: man output carries
// troff markers and the full command tree (both --dest DIR and --dest -).
func TestManPages(t *testing.T) {
	bin := buildBinary(t)
	env := smokeEnv(t.TempDir(), t.TempDir())

	t.Run("stdout single page", func(t *testing.T) {
		stdout, err := runSmoke(t, bin, env, "man")
		if err != nil {
			t.Fatalf("man: %v", err)
		}
		assertManTree(t, stdout)
	})
	t.Run("dest dir tree", func(t *testing.T) {
		dir := t.TempDir()
		stdout, err := runSmoke(t, bin, env, "man", "--dest", dir)
		if err != nil {
			t.Fatalf("man --dest: %v", err)
		}
		if !strings.Contains(stdout, dir) {
			t.Errorf("man --dest must print written paths; got %q", stdout)
		}
		pages, err := filepath.Glob(filepath.Join(dir, "*"))
		if err != nil || len(pages) == 0 {
			t.Fatalf("man --dest wrote no pages: %v", err)
		}
		// The root page carries the SEE ALSO tree; assert it (not an
		// arbitrary pages[0] subcommand page).
		root, err := os.ReadFile(filepath.Join(dir, "brainbag.1"))
		if err != nil {
			t.Fatalf("root page brainbag.1 missing: %v", err)
		}
		assertManTree(t, string(root))
	})
}

// assertManTree checks the troff header and the full command tree on the
// ROOT page (GenManTree splits one page per command; the root page's
// SEE ALSO section links every subcommand).
func assertManTree(t *testing.T, man string) {
	t.Helper()
	if !strings.Contains(man, `.TH "BRAINBAG"`) {
		t.Errorf("man output missing .TH header")
	}
	for _, sub := range []string{"install", "init", "doctor", "status", "search", "ask", "capture", "sync", "serve", "mcp", "import"} {
		if !strings.Contains(man, sub) {
			t.Errorf("man output missing subcommand %q", sub)
		}
	}
}
