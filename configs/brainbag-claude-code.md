# brainbag-mcp — Claude Code

**Where this lives:** registered by the `claude` CLI (user scope by default);
the raw JSON equivalent goes in `~/.claude.json` under the `"mcpServers"` key,
or in a project's `.mcp.json` to share the wiring with a team.

Run (`./install.sh` does this for you when the `claude` CLI is on PATH — it
builds the server first):

```bash
claude mcp add brainbag -- node <repo>/brainbag-mcp/dist/index.js
```

Replace `<repo>` with the absolute path of this checkout, and build the
server once: `cd <repo>/brainbag-mcp && npm install && npm run build`.

Raw JSON equivalent — **both** servers, `brainbag` beside `basic-memory`
(same `mcpServers` shape Claude Desktop uses):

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

Check with `claude mcp list`. brainbag's tools are namespaced
(`mcp__brainbag__recall`), so they cannot shadow the basic-memory tools.

Snippet is self-checked against this repo's README by
`scripts/verify_snippets.py` — brainbag snippets are ours, not upstream's.
