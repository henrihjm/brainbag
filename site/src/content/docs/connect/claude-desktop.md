---
title: "Connect Claude Desktop"
description: "Paste the MCP server block into claude_desktop_config.json and restart."
order: 3
source: "configs/claude-desktop.md"
---

Claude Desktop talks to the store over stdio MCP: the AI writes notes as you
talk, and search runs through the MCP tools.

## Where this file lives

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS).
Create it if it does not exist, paste the block below, then **restart Claude
Desktop**.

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

Notes land in `~/basic-memory` by default.

## The flag that must never drop

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that
touches basic-memory: it depends on a FastMCP 4 pre-release, and without the
flag dependency resolution silently ages out.

Other guides: [Claude Code](/docs/connect/claude-code) ·
[Cursor](/docs/connect/cursor) · [Codex CLI](/docs/connect/codex) ·
[VS Code](/docs/connect/vscode) · [ChatGPT](/docs/connect/chatgpt)
