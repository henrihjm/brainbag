---
title: "Connect VS Code"
description: "Add the server under the 'mcp' → 'servers' key in your User Settings (JSON)."
order: 6
source: "configs/vscode.md"
---

VS Code talks to the store over stdio MCP: the agent writes notes during
tasks, and recall runs through the same MCP tools.

## Where this file lives

`mcp.json`, reached via **User Settings (JSON)** — Command Palette →
`Preferences: Open User Settings (JSON)`. The `"mcp"` → `"servers"` key is
what VS Code reads. Merge it into your existing settings rather than
replacing the file.

## Wiring

```json
{
  "mcp": {
    "servers": {
      "basic-memory": {
        "command": "uvx",
        "args": ["--prerelease=allow", "basic-memory", "mcp"]
      }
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
[Cursor](/docs/connect/cursor) · [Codex CLI](/docs/connect/codex) ·
[ChatGPT](/docs/connect/chatgpt)
