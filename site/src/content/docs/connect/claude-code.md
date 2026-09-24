---
title: "Connect Claude Code"
description: "Register the MCP server with the claude CLI — or paste the JSON equivalent."
order: 2
source: "configs/claude-code.md"
---

Claude Code talks to the store over stdio MCP: the AI writes notes, and the
session-start briefing pulls your context in.

## Where this lives

Registered by the `claude` CLI (user scope by default). The raw JSON
equivalent goes in `~/.claude.json` under the `"mcpServers"` key — or in a
project's `.mcp.json` to share the wiring with a team.

## Wiring

`./install.sh` runs this for you when the `claude` CLI is on PATH; to do it
by hand:

```bash
claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp
```

The raw JSON equivalent (the same `mcpServers` shape Claude Desktop uses):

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

Check the registration with `claude mcp list`.

## The flag that must never drop

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that
touches basic-memory: it depends on a FastMCP 4 pre-release, and without the
flag dependency resolution silently ages out.

## For the full memory bridge

The MCP server is the floor, not the ceiling. Install the
[Claude Code plugin](/docs/plugin) for session-start briefings,
pre-compaction checkpoints, and the `/basic-memory:*` commands. Without it,
Claude Code still reads and writes the store — it just skips those.

Other guides: [Claude Desktop](/docs/connect/claude-desktop) ·
[Cursor](/docs/connect/cursor) · [Codex CLI](/docs/connect/codex) ·
[VS Code](/docs/connect/vscode) · [ChatGPT](/docs/connect/chatgpt)
