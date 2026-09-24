# Cursor

**Where this file lives:** `.cursor/mcp.json` in the project root (this project
only) or `~/.cursor/mcp.json` (all projects). On Windows, that is
`.cursor\mcp.json` (project) or `%USERPROFILE%\.cursor\mcp.json` (global).

Windows caveat: a Cursor forum thread (Mar 2025) reported project-level
`mcp.json` configuration not loading on Windows 11 — fix status unverified. If
the project-scope wiring silently does nothing, use the global
`%USERPROFILE%\.cursor\mcp.json` instead.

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

Snippet matches the official basic-memory README, "Cursor" section
(github.com/basicmachines-co/basic-memory).
