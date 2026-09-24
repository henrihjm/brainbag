# brainbag-mcp — Cursor

**Where this file lives:** `.cursor/mcp.json` in the project root (this
project only) or `~/.cursor/mcp.json` (all projects).

This wires **both** servers: `basic-memory` (the store) and `brainbag`
(the workflow tools). Replace `<repo>` with the absolute path of this
checkout, and build the server once:
`cd <repo>/brainbag-mcp && npm install && npm run build` — or let
`./install.sh` do it.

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

If Cursor's model degrades under tool bloat, drop `brainbag` first —
`basic-memory` keeps storage fidelity on its own. For connection problems,
check `MCP Logs` in the Output panel.

Snippet is self-checked against this repo's README by
`scripts/verify_snippets.py` — brainbag snippets are ours, not upstream's.
