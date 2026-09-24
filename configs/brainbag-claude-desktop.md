# brainbag-mcp — Claude Desktop

**Where this file lives:** `~/Library/Application Support/Claude/claude_desktop_config.json`
(macOS). Create it if it does not exist, paste the block below, then restart
Claude Desktop. Notes land in `~/basic-memory` by default.

This wires **both** servers: `basic-memory` (the store) and `brainbag`
(the workflow tools — remember, recall, forget, link, timeline, brief).
Replace `<repo>` with the absolute path of this checkout, and build the
server once: `cd <repo>/brainbag-mcp && npm install && npm run build` —
or let `./install.sh` do it.

```json
{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"]
    },
    "brainbag": {
      "command": "node",
      "args": ["<repo>/brainbag-mcp/dist/index.js"]
    }
  }
}
```

Snippet is self-checked against this repo's README by
`scripts/verify_snippets.py` — brainbag snippets are ours, not upstream's.
