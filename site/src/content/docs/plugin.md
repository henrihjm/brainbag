---
title: "Claude Code plugin"
description: "Session-start briefings, pre-compaction checkpoints, and the /basic-memory commands."
order: 9
source: "README § Claude Code plugin add-on"
---

With the MCP server connected (the [installer](/docs/getting-started) does
this), the plugin adds session-start briefings, pre-compaction checkpoints,
and the `/basic-memory:*` commands:

```bash
claude plugin marketplace add basicmachines-co/basic-memory
claude plugin install basic-memory@basicmachines-co
```

## The `bm install claude-code` caveat

Upstream's README now shows `bm install claude-code` for this. That command
did not exist in the release the kit installs when we re-verified against
basic-memory 0.23.2 (September 24, 2026) — the `claude plugin` commands above
are the working path until a newer release ships it.

To check what your own install has: `bm --version`, then `bm --help`.

## Without the plugin

Claude Code still reads and writes the store; it just skips the briefings and
checkpoints. See [Connect Claude Code](/docs/connect/claude-code) for the
base wiring.
