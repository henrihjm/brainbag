# Claude Desktop

**Where this file lives:**

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Create it if it does not exist, paste the block below, then restart
Claude Desktop. Notes land in `~/basic-memory` by default (on Windows:
`%USERPROFILE%\basic-memory`).

*Source (Windows row):* modelcontextprotocol.io MCP quickstart, "Connect to
local MCP servers" — "Windows: `%APPDATA%\Claude\claude_desktop_config.json`"
(fetched 2026-09-24).

```json
{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["--prerelease=allow", "basic-memory", "mcp"]
    }
  }
}
```

Snippet matches the official basic-memory README, "Claude Desktop" section
(github.com/basicmachines-co/basic-memory).
