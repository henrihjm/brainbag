# Claude Code

**Where this lives:** registered by the `claude` CLI (user scope by default); the
raw JSON equivalent goes in `~/.claude.json` under the `"mcpServers"` key, or in
a project's `.mcp.json` to share the wiring with a team.

Run (`./install.sh` does this for you when the `claude` CLI is on PATH):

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
