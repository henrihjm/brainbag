package uvtool

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// TestPrereleaseInvariant is THE spec invariant: every argv shape the
// builder can emit that resolves basic-memory carries --prerelease=allow.
// A builder shape added without the flag fails here — no call site can
// forget the flag because no call site builds uv argv.
func TestPrereleaseInvariant(t *testing.T) {
	shapes := map[string][]string{
		"uvx mcp":             UvxArgs("basic-memory", "mcp"),
		"uvx status":          UvxArgs("basic-memory", "status", "--json"),
		"uvx search-notes":    UvxArgs("basic-memory", "tool", "search-notes", "query", "--json"),
		"uvx write-note":      UvxArgs("basic-memory", "tool", "write-note", "--title", "t"),
		"uvx read-note":       UvxArgs("basic-memory", "tool", "read-note", "permalink"),
		"uvx project list":    UvxArgs("basic-memory", "project", "list", "--json"),
		"uvx import chatgpt":  UvxArgs("basic-memory", "import", "chatgpt", "file.json"),
		"uvx mcp http":        UvxArgs("basic-memory", "mcp", "--transport", "streamable-http"),
		"uv tool install":     UvToolInstallArgs("basic-memory"),
		"server registration": ServerArgv(),
	}
	for name, argv := range shapes {
		if !hasPrerelease(argv) {
			t.Errorf("%s: argv missing %s: %q", name, PrereleaseFlag, argv)
		}
	}
}

func hasPrerelease(argv []string) bool {
	for _, a := range argv {
		if a == PrereleaseFlag {
			return true
		}
	}
	return false
}

// TestUvxArgsPrependsFlagBeforePackage pins the flag position: uvx parses
// its own options first, so the flag must precede the package name.
func TestUvxArgsPrependsFlagBeforePackage(t *testing.T) {
	argv := UvxArgs("basic-memory", "mcp")
	if argv[0] != PrereleaseFlag || argv[1] != "basic-memory" {
		t.Errorf("flag must precede the package: %q", argv)
	}
}

// TestServerCommandVerbatim pins the one string that must never drift from
// the configs/ templates (spec invariant).
func TestServerCommandVerbatim(t *testing.T) {
	want := "uvx --prerelease=allow basic-memory mcp"
	if got := ServerCommand(); got != want {
		t.Errorf("ServerCommand() = %q, want %q", got, want)
	}
	if got := ServerArgv(); len(got) == 0 || got[0] != "uvx" || !hasPrerelease(got) {
		t.Errorf("ServerArgv() = %q, want uvx-first with the flag", got)
	}
}

func TestLocatePrefersPATHAndFallsBackToLocalBin(t *testing.T) {
	dir := t.TempDir()
	script := filepath.Join(dir, ".local", "bin", "bm")
	if err := os.MkdirAll(filepath.Dir(script), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(script, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}

	notOnPath := func(string) (string, error) { return "", errors.New("not on path") }
	home := func() (string, error) { return dir, nil }

	got, err := locate(notOnPath, home, "bm")
	if err != nil || got != script {
		t.Errorf("locate() = %q, %v; want the ~/.local/bin fallback %q", got, err, script)
	}

	// A PATH hit wins over the fallback when both exist.
	onPath := func(string) (string, error) { return "/usr/local/bin/bm", nil }
	if got, err = locate(onPath, home, "bm"); err != nil || got != "/usr/local/bin/bm" {
		t.Errorf("locate() = %q, %v; want the PATH hit", got, err)
	}

	// A non-executable fallback file must not be returned, and the error
	// must point the user at `brainbag install`.
	if err := os.Chmod(script, 0o644); err != nil {
		t.Fatal(err)
	}
	_, err = locate(notOnPath, home, "bm")
	if err == nil || !strings.Contains(err.Error(), "brainbag install") {
		t.Errorf("locate() error = %v; want the install hint", err)
	}
}
