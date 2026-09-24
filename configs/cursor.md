# Cursor

**Where this file lives:** `.cursor/mcp.json` in the project root (this project
only) or `~/.cursor/mcp.json` (all projects).

```json
{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--from", "basic-memory==0.23.2", "--prerelease=allow", "basic-memory", "mcp"]
    }
  }
}
```

Adapted from the official basic-memory README, "Cursor" section
(github.com/basicmachines-co/basic-memory): brainbag inserts the version pin
(`--from basic-memory==<pinned>`, the argv internal/wiring.ServerCommand
builds); the rest is the upstream snippet. `brainbag upgrade` keeps the pin
current — if you edit this file by hand, match its printed snippet.
