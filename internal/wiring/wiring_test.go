// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package wiring_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/henrihjm/brainbag/internal/wiring"
)

func TestServerCommandExactArgv(t *testing.T) {
	got := wiring.ServerCommand("0.23.2")
	want := []string{
		"uvx",
		"--from", "basic-memory==0.23.2",
		"--prerelease=allow",
		"basic-memory",
		"mcp",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ServerCommand() = %q, want %q", got, want)
	}
}

// spyRunner records every call and can fail calls with a given prefix.
type spyRunner struct {
	calls  [][]string
	failOn []string
}

func (s *spyRunner) Run(name string, args ...string) (string, error) {
	call := append([]string{name}, args...)
	s.calls = append(s.calls, call)
	if len(s.failOn) > 0 && len(call) >= len(s.failOn) && reflect.DeepEqual(call[:len(s.failOn)], s.failOn) {
		return "boom", errors.New("boom")
	}
	return "", nil
}

func TestApplyClaudeCodeRegistersPinnedForm(t *testing.T) {
	r := &spyRunner{}
	if err := wiring.ApplyClaudeCode(r, "0.23.2"); err != nil {
		t.Fatalf("ApplyClaudeCode(): %v", err)
	}
	want := [][]string{
		{"claude", "mcp", "remove", "basic-memory"},
		{"claude", "mcp", "add", "basic-memory", "--",
			"uvx", "--from", "basic-memory==0.23.2", "--prerelease=allow", "basic-memory", "mcp"},
	}
	if !reflect.DeepEqual(r.calls, want) {
		t.Fatalf("calls = %q, want %q", r.calls, want)
	}
}

func TestApplyClaudeCodeToleratesRemoveFailure(t *testing.T) {
	r := &spyRunner{failOn: []string{"claude", "mcp", "remove"}}
	if err := wiring.ApplyClaudeCode(r, "0.23.2"); err != nil {
		t.Fatalf("remove failure (absence) must be tolerated, got %v", err)
	}
	if len(r.calls) != 2 {
		t.Fatalf("add must still run after failed remove, calls = %q", r.calls)
	}
}

func TestApplyClaudeCodeSurfacesAddFailure(t *testing.T) {
	r := &spyRunner{failOn: []string{"claude", "mcp", "add"}}
	if err := wiring.ApplyClaudeCode(r, "0.23.2"); err == nil {
		t.Fatal("add failure must surface, not be swallowed")
	}
}

func TestSnippetsContainPinnedFormForAllFileClients(t *testing.T) {
	got := wiring.Snippets("0.23.2")
	for _, want := range []string{
		`"basic-memory==0.23.2"`,
		`"--prerelease=allow"`,
		`"mcpServers"`,               // Claude Desktop + Cursor
		`"servers"`,                  // VS Code nests under mcp.servers
		`[mcp_servers.basic-memory]`, // Codex TOML
		"claude_desktop_config.json", // where-it-lands hints
		"uvx",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("Snippets() missing %q", want)
		}
	}
}
