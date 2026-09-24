# Codex CLI

**Where this file lives:** `~/.codex/config.toml` — add the table below to the
existing file (do not replace the whole file if you have other settings). On
Windows, `~` resolves to `%USERPROFILE%`, i.e. `%USERPROFILE%\.codex\config.toml`
(community-documented; OpenAI's docs do not print a literal path).

> **Windows caveat:** OpenAI documents Codex CLI as experimental on native
> Windows: "Windows support is experimental. For the best Windows experience,
> use Codex in a WSL workspace" (developers.openai.com/codex, fetched
> 2026-09-24). If wiring on native Windows misbehaves, prefer the
> [WSL2 setup](../docs/windows-wsl2.md).

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]
```

Optional: pre-approve eligible Basic Memory tools so writes don't prompt every
time. Destructive tools still require approval. From the same upstream README:

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--prerelease=allow", "basic-memory", "mcp"]
default_tools_approval_mode = "approve"
```

Snippet matches the official basic-memory README, "Codex CLI" section
(github.com/basicmachines-co/basic-memory).
