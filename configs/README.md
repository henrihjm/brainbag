# configs/ — per-client wiring templates

Every template starts the same MCP server over stdio:

```bash
uvx --prerelease=allow basic-memory mcp
```

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that touches
basic-memory (it depends on a FastMCP 4 pre-release); without it the install
silently ages out.

Each file's header says where it lands on disk. On Windows, `~` resolves to
`%USERPROFILE%` (typically `C:\Users\<name>`), and the note store is
`%USERPROFILE%\basic-memory`. One Windows-specific warning: GUI clients spawn
`uvx` by bare command name and inherit Explorer's PATH, which does **not**
refresh until you sign out/in — after running the installer, open a new
terminal (GUI clients: sign out and back in) before pasting wiring, or the
client will silently show no memory tools.

| Client | Template | Where it lands (macOS / Linux) | Where it lands (Windows) |
|---|---|---|---|
| Claude Desktop | [claude-desktop.md](claude-desktop.md) | `~/Library/Application Support/Claude/claude_desktop_config.json` | `%APPDATA%\Claude\claude_desktop_config.json` |
| Claude Code | [claude-code.md](claude-code.md) | `claude mcp add` (or `~/.claude.json` / project `.mcp.json`) | `claude mcp add` (or `%USERPROFILE%\.claude.json` / project `.mcp.json`) |
| Cursor | [cursor.md](cursor.md) | `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global) | `.cursor\mcp.json` (project) or `%USERPROFILE%\.cursor\mcp.json` (global) |
| Codex CLI | [codex.md](codex.md) | `~/.codex/config.toml` | `%USERPROFILE%\.codex\config.toml` *(experimental on native Windows — see the [WSL2 guide](../docs/windows-wsl2.md))* |
| VS Code | [vscode.md](vscode.md) | `mcp.json` — the `"servers"` key in User Settings (JSON) | `mcp.json` in your user profile — via **MCP: Open User Configuration** |
| ChatGPT | [chatgpt.md](chatgpt.md) | Custom GPT / connector — cloud path is zero-config | Same — cloud, nothing on disk (platform-agnostic) |

Snippets match the official basic-memory README
(github.com/basicmachines-co/basic-memory) as fetched on 2026-09-24.
