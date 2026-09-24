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
        "args": ["--prerelease=allow", "basic-memory", "mcp"]
      }
    }
  }
}
```

Snippet matches the official basic-memory README, "VS Code" section
(github.com/basicmachines-co/basic-memory).
