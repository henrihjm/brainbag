# Codex CLI

**Where this file lives:** `~/.codex/config.toml` — add the table below to the
existing file (do not replace the whole file if you have other settings).

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--from", "basic-memory==0.23.2", "--prerelease=allow", "basic-memory", "mcp"]
```

Optional: pre-approve eligible Basic Memory tools so writes don't prompt every
time. Destructive tools still require approval. From the same upstream README:

```toml
[mcp_servers.basic-memory]
command = "uvx"
args = ["--from", "basic-memory==0.23.2", "--prerelease=allow", "basic-memory", "mcp"]
default_tools_approval_mode = "approve"
```

Adapted from the official basic-memory README, "Codex CLI" section
(github.com/basicmachines-co/basic-memory): brainbag inserts the version pin
(`--from basic-memory==<pinned>`, the argv internal/wiring.ServerCommand
builds); the rest is the upstream snippet. `brainbag upgrade` keeps the pin
current — if you edit this file by hand, match its printed snippet.
