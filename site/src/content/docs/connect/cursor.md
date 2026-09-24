---
title: "Connect Cursor"
description: "Add the MCP server to .cursor/mcp.json — per project or globally."
order: 4
source: "configs/cursor.md"
---

Cursor talks to the store over stdio MCP: the agent writes notes during
tasks, and recall runs through the same MCP tools.

## Where this file lives

`.cursor/mcp.json` in the project root (this project only) or
`~/.cursor/mcp.json` (all projects).

## Wiring

```json
{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"]
    }
  }
}
```

## The flag that must never drop

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that
touches basic-memory: it depends on a FastMCP 4 pre-release, and without the
flag dependency resolution silently ages out.

Other guides: [Claude Code](/docs/connect/claude-code) ·
[Claude Desktop](/docs/connect/claude-desktop) ·
[Codex CLI](/docs/connect/codex) · [VS Code](/docs/connect/vscode) ·
[ChatGPT](/docs/connect/chatgpt)
