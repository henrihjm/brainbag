---
title: "Connect ChatGPT"
description: "ChatGPT connects over HTTPS, not stdio — the cloud connector is the zero-config path."
order: 7
source: "configs/chatgpt.md"
---

ChatGPT cannot join the stdio wiring every other client uses — it connects
over HTTPS. That is a platform constraint, not a basic-memory one.

## Where this lives

Nothing on disk. ChatGPT connects to a hosted endpoint, not to a local stdio
server.

## Primary path (zero config): Basic Memory Cloud

The upstream
[ChatGPT integration guide](https://docs.basicmemory.com/integrations/chatgpt/)
documents two cloud routes:

1. **Plugin directory (recommended):** in ChatGPT, open the plugin directory,
   search for **Basic Memory Cloud**, connect, and complete the OAuth flow.
   No Developer mode required.
2. **Manual custom MCP:** enable Developer mode (Settings → Apps & Connectors
   → Advanced settings), create a connector named "Basic Memory" with server
   URL `https://cloud.basicmemory.com/mcp`, and complete OAuth.

Both routes talk to the hosted service, so ChatGPT sees the notes you sync
there — not the raw `~/basic-memory` folder on your disk. That is the "Yes,
via cloud" caveat from the [comparison table](/#comparison).

## Fully local alternative

A fully local store needs a publicly reachable endpoint for ChatGPT's
connector — expose it through a tunnel if you go that route. More moving
parts, and the path is undocumented upstream. Either way the store speaks the
same OpenAI-compatible `search`/`fetch` tools.

Other guides: [Claude Code](/docs/connect/claude-code) ·
[Claude Desktop](/docs/connect/claude-desktop) ·
[Cursor](/docs/connect/cursor) · [Codex CLI](/docs/connect/codex) ·
[VS Code](/docs/connect/vscode)
