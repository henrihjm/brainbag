# brainbag-mcp — VS Code

**Where this file lives:** `mcp.json` reached via **User Settings (JSON)** —
Command Palette → `Preferences: Open User Settings (JSON)`. The `"mcp"` →
`"servers"` key is what VS Code reads; merge it into existing settings rather
than replacing the file.

This wires **both** servers: `basic-memory` (the store) and `brainbag`
(the workflow tools). Replace `<repo>` with the absolute path of this
checkout, and build the server once:
`cd <repo>/brainbag-mcp && npm install && npm run build` — or let
`./install.sh` do it.

```json
{
  "mcp": {
    "servers": {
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
}
```

Check with Command Palette → `MCP: List Servers`; accept the trust dialog on
first start.

Snippet is self-checked against this repo's README by
`scripts/verify_snippets.py` — brainbag snippets are ours, not upstream's.
