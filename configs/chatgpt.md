# ChatGPT

**Where this lives:** nothing on disk — ChatGPT connects over HTTPS to a hosted
endpoint, not to a local stdio server. This wiring is platform-agnostic:
identical on Windows, macOS, and Linux — nothing lands on disk on any of them.

**Primary path (zero config): Basic Memory Cloud.** The upstream ChatGPT
integration guide (https://docs.basicmemory.com/integrations/chatgpt/)
documents two cloud routes:

1. **Plugin directory (recommended):** in ChatGPT, open the Plugin directory,
   search for **Basic Memory Cloud**, connect, and complete the OAuth flow. No
   Developer mode required.
2. **Manual custom MCP:** enable Developer mode (Settings → Apps & Connectors →
   Advanced settings), create a connector named "Basic Memory" with server URL
   `https://cloud.basicmemory.com/mcp`, and complete OAuth.

Both talk to the hosted service, so ChatGPT sees the notes you sync there —
not the raw `~/basic-memory` folder on your disk.

**Fully local alternative (undocumented upstream, more moving parts):** a
custom MCP connector needs a publicly reachable endpoint, so a fully local
store means exposing it through a tunnel. If you go this route, the store
still speaks the same OpenAI-compatible `search`/`fetch` tools.

ChatGPT cannot join the MCP stdio wiring every other client uses — that is a
platform constraint, not a basic-memory one.
