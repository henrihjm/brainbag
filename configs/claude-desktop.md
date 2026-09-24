# Claude Desktop

**Where this file lives:** `~/Library/Application Support/Claude/claude_desktop_config.json`
(macOS). Create it if it does not exist, paste the block below, then restart
Claude Desktop. Notes land in `~/basic-memory` by default.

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

Adapted from the official basic-memory README, "Claude Desktop" section
(github.com/basicmachines-co/basic-memory): brainbag inserts the version pin
(`--from basic-memory==<pinned>`, the argv internal/wiring.ServerCommand
builds); the rest is the upstream snippet. `brainbag upgrade` keeps the pin
current — if you edit this file by hand, match its printed snippet.
