# VS Code

**Where this file lives:** `mcp.json` reached via **User Settings (JSON)** —
Command Palette → `Preferences: Open User Settings (JSON)`. The `"mcp"` →
`"servers"` key is what VS Code reads; merge it into existing settings rather
than replacing the file.

```json
{
  "mcp": {
    "servers": {
      "basic-memory": {
        "command": "uvx",
        "args": ["--from", "basic-memory==0.23.2", "--prerelease=allow", "basic-memory", "mcp"]
      }
    }
  }
}
```

Adapted from the official basic-memory README, "VS Code" section
(github.com/basicmachines-co/basic-memory): brainbag inserts the version pin
(`--from basic-memory==<pinned>`, the argv internal/wiring.ServerCommand
builds); the rest is the upstream snippet. `brainbag upgrade` keeps the pin
current — if you edit this file by hand, match its printed snippet.
