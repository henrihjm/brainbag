// Package uvtool is the single gate to the uv lane (spec: everything that
// touches basic-memory): it locates uv-managed binaries and builds every
// uv/uvx argv, so no call site can construct a uv command that forgets
// --prerelease=allow (spec invariant: the flag is never user-facing).
package uvtool

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// PrereleaseFlag is required on EVERY uv/uvx invocation that resolves
// basic-memory or its dependencies: upstream pins fastmcp==4.0.0b1, and
// without the flag dependency resolution silently ages out (spec invariant,
// verified against basic-memory v0.23.2).
const PrereleaseFlag = "--prerelease=allow"

// UvxArgs builds the argument list for uvx (the binary name is supplied by
// the exec site). Every uvx call site goes through here; the invariant test
// in uvtool_test.go asserts the flag on every shape the builder can emit.
func UvxArgs(args ...string) []string {
	return append([]string{PrereleaseFlag}, args...)
}

// UvToolInstallArgs builds argv for `uv tool install <pkg>` with the flag
// trailing — byte-identical to install.sh's invocation.
func UvToolInstallArgs(pkg string) []string {
	return []string{"tool", "install", pkg, PrereleaseFlag}
}

// UvToolListArgs builds argv for `uv tool list`. It resolves no package, so
// the prerelease flag is unnecessary here — but the shape still lives in
// this builder so no call site constructs uv argv by hand.
func UvToolListArgs() []string {
	return []string{"tool", "list"}
}

// ServerArgv is the canonical MCP registration argv INCLUDING the uvx
// binary name — what `claude mcp add` and every configs/ template
// register: uvx --prerelease=allow basic-memory mcp (spec invariant:
// registered verbatim, never rewritten with absolute paths).
func ServerArgv() []string {
	return append([]string{"uvx"}, UvxArgs("basic-memory", "mcp")...)
}

// ServerCommand renders ServerArgv as the paste-ready registration string
// printed by `brainbag install` and doctor hints.
func ServerCommand() string {
	return strings.Join(ServerArgv(), " ")
}

// Locate finds a binary: exec.LookPath first, then the uv default install
// dir, because fresh installs are not on the calling shell's PATH yet
// (install.sh exports PATH for its own run; this fallback gives a Go
// process the same reach).
func Locate(name string) (string, error) {
	return locate(exec.LookPath, os.UserHomeDir, name)
}

// locate is the injectable core of Locate (unit tests stub both probes).
func locate(lookPath func(string) (string, error), home func() (string, error), name string) (string, error) {
	if p, err := lookPath(name); err == nil {
		return p, nil
	}
	h, err := home()
	if err != nil {
		return "", fmt.Errorf("resolve home dir: %w", err)
	}
	fallback := filepath.Join(h, ".local", "bin", name)
	if st, err := os.Stat(fallback); err == nil && st.Mode()&0o111 != 0 {
		return fallback, nil
	}
	return "", fmt.Errorf("%s not found on PATH or ~/.local/bin — run `brainbag install`", name)
}
