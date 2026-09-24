# VS Code

**Where this file lives:** `mcp.json` reached via **User Settings (JSON)** —
Command Palette → `Preferences: Open User Settings (JSON)`. The `"mcp"` →
`"servers"` key is what VS Code reads; merge it into existing settings rather
than replacing the file.

On Windows, reach the same user-profile file with **MCP: Open User
Configuration** (Command Palette) — it opens the `mcp.json` in your user
profile folder, and each VS Code profile can have its own `mcp.json`. VS Code's
MCP docs point to this command rather than a fixed install path, so use the
command instead of navigating by hand. One Windows parity note: MCP sandboxing
is not available on Windows (irrelevant here — basic-memory runs as a plain
stdio server). Source: code.visualstudio.com/docs/copilot/chat/mcp-servers
(fetched 2026-09-24).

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
