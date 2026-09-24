# brainbag-mcp — Codex CLI

**Where this file lives:** `~/.codex/config.toml` — add the tables below to
the existing file (do not replace the whole file if you have other settings).

This wires **both** servers: `basic-memory` (the store) and `brainbag`
(the workflow tools). Replace `<repo>` with the absolute path of this
checkout, and build the server once:
`cd <repo>/brainbag-mcp && npm install && npm run build` — or let
`./install.sh` do it.

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]

[mcp_servers.brainbag]
command = "node"
args = ["<repo>/brainbag-mcp/dist/index.js"]
```

Optional: pre-approve eligible brainbag tools so calls don't prompt every
time (its tools carry MCP annotation hints — `recall`, `timeline`, and
`brief` are read-only; `forget` is destructive and still prompts):

```toml
[mcp_servers.brainbag]
command = "node"
args = ["<repo>/brainbag-mcp/dist/index.js"]
default_tools_approval_mode = "approve"
```

Check with `/mcp` in the Codex TUI.

Snippet is self-checked against this repo's README by
`scripts/verify_snippets.py` — brainbag snippets are ours, not upstream's.
