# configs/ — per-client wiring templates

Every template starts the same MCP server over stdio:

```bash
uvx --prerelease=allow basic-memory mcp
```

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that touches
basic-memory (it depends on a FastMCP 4 pre-release); without it the install
silently ages out.

Each file's header says where it lands on disk:

| Client | Template | Where it lands |
|---|---|---|
| Claude Desktop | [claude-desktop.md](claude-desktop.md) | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Claude Code | [claude-code.md](claude-code.md) | `claude mcp add` (or `~/.claude.json` / project `.mcp.json`) |
| Cursor | [cursor.md](cursor.md) | `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global) |
| Codex CLI | [codex.md](codex.md) | `~/.codex/config.toml` |
| VS Code | [vscode.md](vscode.md) | `mcp.json` — the `"servers"` key in User Settings (JSON) |
| ChatGPT | [chatgpt.md](chatgpt.md) | Custom GPT / connector — cloud path is zero-config |

Snippets match the official basic-memory README
(github.com/basicmachines-co/basic-memory) as fetched on 2026-09-24.
