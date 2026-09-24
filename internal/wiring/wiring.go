// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Package wiring defines the one place the client launch line is constructed
// (spec: "Wiring enforcement — the pin that clients actually run") and the
// transitions that keep managed wiring in lockstep with the pinned
// basic-memory version.
package wiring

import (
	"bytes"
	"fmt"
	"os/exec"
	"strconv"
	"strings"
)

// ServerCommand returns the exact argv every managed client executes for the
// pinned basic-memory version. The pinned `--from` form is what makes the
// version pin real for every consumer (Option A in the spec); keep
// --prerelease=allow on every uv line touching basic-memory — it depends on a
// FastMCP 4 pre-release.
func ServerCommand(basicMemoryVersion string) []string {
	return []string{
		"uvx",
		"--from", "basic-memory==" + basicMemoryVersion,
		"--prerelease=allow",
		"basic-memory",
		"mcp",
	}
}

// CommandRunner executes a command and returns its combined output. It is an
// interface so every exec touchpoint is mockable in tests (spec: "An injected
// CommandRunner interface makes every exec/HTTP touchpoint mockable").
type CommandRunner interface {
	Run(name string, args ...string) (string, error)
}

type execRunner struct{}

// RealRunner shells out via os/exec.
func RealRunner() CommandRunner { return execRunner{} }

func (execRunner) Run(name string, args ...string) (string, error) {
	var out bytes.Buffer
	cmd := exec.Command(name, args...)
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return out.String(), err
	}
	return out.String(), nil
}

// ApplyClaudeCode re-registers the basic-memory server in Claude Code using
// the pinned launch line: `claude mcp remove basic-memory` first, then
// `claude mcp add basic-memory -- <ServerCommand(v)>`.
//
// The remove failure is deliberately tolerated: it almost always means the
// server was never registered, and the add below is the operation whose
// failure must surface.
func ApplyClaudeCode(r CommandRunner, basicMemoryVersion string) error {
	_, _ = r.Run("claude", "mcp", "remove", "basic-memory") // tolerate absence

	args := append([]string{"mcp", "add", "basic-memory", "--"}, ServerCommand(basicMemoryVersion)...)
	if out, err := r.Run("claude", args...); err != nil {
		return fmt.Errorf("register pinned server in Claude Code: %w (output: %s)", err, out)
	}
	return nil
}

// Snippets renders paste-ready wiring for the file-based clients (Claude
// Desktop, Cursor, VS Code, Codex) whose config files are user-owned —
// brainbag prints these rather than editing user files silently. Shapes match
// the configs/ templates, with the pinned version baked into args.
func Snippets(basicMemoryVersion string) string {
	argv := ServerCommand(basicMemoryVersion)
	args := argv[1:] // argv[0] is the command ("uvx"); the rest are its args
	quoted := make([]string, len(args))
	for i, a := range args {
		quoted[i] = strconv.Quote(a)
	}
	jsonArgs := strings.Join(quoted, ", ")

	return fmt.Sprintf(`Paste-ready wiring for file-based clients (their config files are user-owned; brainbag never edits them silently). Server command: %s

Claude Desktop — ~/Library/Application Support/Claude/claude_desktop_config.json (macOS)

{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": [%s]
    }
  }
}

Cursor — .cursor/mcp.json (project) or ~/.cursor/mcp.json (global)

{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": [%s]
    }
  }
}

VS Code — the "mcp" → "servers" key in User Settings (JSON)

{
  "mcp": {
    "servers": {
      "basic-memory": {
        "command": "uvx",
        "args": [%s]
      }
    }
  }
}

Codex — ~/.codex/config.toml

[mcp_servers.basic-memory]
command = "uvx"
args = [%s]
`, strings.Join(argv, " "), jsonArgs, jsonArgs, jsonArgs, jsonArgs)
}

// PrintSnippets writes the file-based client snippets to stdout.
func PrintSnippets(basicMemoryVersion string) {
	fmt.Print(Snippets(basicMemoryVersion))
}
