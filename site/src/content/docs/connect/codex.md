---
title: "Connect Codex CLI"
description: "Add the MCP server table to ~/.codex/config.toml."
order: 5
source: "configs/codex.md"
---

Codex CLI talks to the store over stdio MCP: the agent writes notes during
tasks, and recall runs through the same MCP tools.

## Where this file lives

`~/.codex/config.toml`. Add the table below to the existing file — do not
replace the whole file if you have other settings.

## Wiring

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]
```

## Optional: fewer write prompts

Pre-approve eligible Basic Memory tools so writes don't prompt every time.
Destructive tools still require approval:

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]
default_tools_approval_mode = "approve"
```

## The flag that must never drop

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that
touches basic-memory: it depends on a FastMCP 4 pre-release, and without the
flag dependency resolution silently ages out.

Other guides: [Claude Code](/docs/connect/claude-code) ·
[Claude Desktop](/docs/connect/claude-desktop) ·
[Cursor](/docs/connect/cursor) · [VS Code](/docs/connect/vscode) ·
[ChatGPT](/docs/connect/chatgpt)
