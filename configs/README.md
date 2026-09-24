# configs/ — per-client wiring templates

Every template starts the same MCP server over stdio:

```bash
uvx --from basic-memory==0.23.2 --prerelease=allow basic-memory mcp
```

The `--from basic-memory==<pinned>` argument is brainbag's addition — it is
the exact argv `internal/wiring.ServerCommand` builds, so every client
executes the pinned version instead of latest-from-PyPI. `brainbag upgrade`
rewrites the managed wiring whenever the pin moves; if you edit a template by
hand, change it in lockstep with the CLI.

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

Snippets are adapted from the official basic-memory README
(github.com/basicmachines-co/basic-memory, fetched 2026-09-24): brainbag
inserts the `--from basic-memory==<pinned>` argument into each upstream
snippet. `scripts/verify_snippets.py` re-checks that adaptation against the
live upstream text on every change.
