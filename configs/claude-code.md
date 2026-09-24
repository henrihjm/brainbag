# Claude Code

**Where this lives:** registered by the `claude` CLI (user scope by default); the
raw JSON equivalent goes in `~/.claude.json` under the `"mcpServers"` key, or in
a project's `.mcp.json` to share the wiring with a team. On Windows, `~` resolves
to `%USERPROFILE%` — the user file is `C:\Users\<name>\.claude.json` — and the
`claude mcp add` command below is identical (Claude Code runs natively on
Windows 10 1809+; see code.claude.com/docs/en/setup).

Run (the repo installer does this for you when the `claude` CLI is on PATH —
`./install.sh` on macOS/Linux, `.\install.ps1` on Windows):

```bash
claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp
```

Raw JSON equivalent (same `mcpServers` shape Claude Desktop uses):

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

Check with `claude mcp list`. For the full memory bridge — session-start
briefings, pre-compaction checkpoints, `/basic-memory:*` commands — also
install the [Claude Code plugin](../README.md#claude-code-plugin-add-on).

Snippet matches the official basic-memory README, "Claude Code" section
(github.com/basicmachines-co/basic-memory).
