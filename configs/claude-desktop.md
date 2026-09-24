# Claude Desktop

**Where this file lives:** `~/Library/Application Support/Claude/claude_desktop_config.json`
(macOS). Create it if it does not exist, paste the block below, then restart
Claude Desktop. Notes land in `~/basic-memory` by default.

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
