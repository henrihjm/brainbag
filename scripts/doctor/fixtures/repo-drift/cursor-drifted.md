# Cursor (deliberately drifted — repo-drift test data)

This file is NOT a real template — it exists so the canonical-command drift
guard has a failing shape to catch (spec drift-guard negative test). The real
template is configs/cursor.md.

**Where this file lives:** `~/.cursor/mcp.json`.

```json
{
  "mcpServers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["basic-memory", "mcp"]
    }
  }
}
```
