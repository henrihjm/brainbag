# The store

> **Layer: engine** — the store itself is upstream
> [basic-memory](https://github.com/basicmachines-co/basic-memory); this page documents its
> behavior as consumed at pinned version **0.23.2**. Where upstream and this page disagree,
> upstream wins. The kit's part is small: [`install.sh`](../../install.sh) installs the engine,
> and its seed-note step suggests the first file.

brainbag gives every AI tool you use one shared memory: a folder of plain Markdown notes at
`~/basic-memory`. That is the whole store — not a database you reach through an app, not a
vendor cloud. Notes are files, and files are the one format every tool, editor, and human
already knows how to read.

## What "the store" actually is

- **`~/basic-memory` is the store.** One Markdown file per note, readable in any editor
  (Obsidian, VS Code, `cat`). Editing the files directly counts — [AGENTS.md](../../AGENTS.md)
  makes that an explicit convention, and [Formats](formats.md) describes the conventions those
  files follow.
- **The engine keeps a SQLite index for speed**, at `~/.basic-memory/memory.db`, next to
  `config.json` and the log. The index is derived state: it exists so search and graph
  navigation are fast. It is not the store, and you never sync it — see [Sync](sync.md).
- **`basic-memory doctor` checks that the files and the index agree.** After editing files by
  hand or syncing machines, it is the first command to run.

## The lifecycle of a fresh store

The index is built lazily, and the default `main` project is registered by the first client
connection — not by the installer. Until then the store is only files: `basic-memory status`
answers with an error ("No projects are set up yet") because there is no index to report yet
(basic-memory 0.23.2 behavior — the [CLI reference](../reference/basic-memory-cli.md) notes
that `status` needs one prior MCP server run).

The whole lifecycle, headless. Seed a note — what the installer's step 5 suggests, here
without an editor:

```bash exec
mkdir -p ~/basic-memory && cat > ~/basic-memory/about-me.md <<'EOF'
---
title: About Me
type: note
permalink: about-me
---

Who I am, current projects, preferences. A few lines is enough.

- [context] Seeded by the brainbag docs examples
EOF
```

```expect
exit: 0
```

Connect once. Any MCP client does this on start; by hand it is one JSON-RPC `initialize`
over stdin:

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-concepts","version":"0"}}}' | basic-memory mcp
```

```expect
exit: 0
contains: serverInfo
contains: Basic Memory
```

The first connection registers the default `main` project at `~/basic-memory` and indexes the
files already there — so `status` now has something to say:

```bash exec
basic-memory status
```

```expect
exit: 0
contains: Project Index
```

And `doctor` verifies that files and index agree:

```bash exec
basic-memory doctor
```

```expect
exit: 0
contains: Doctor checks passed.
```

## Why this design

Because the store is files: [sync](sync.md) is whatever syncs a folder, [formats](formats.md)
are conventions on plain Markdown rather than an API, and no app holds your knowledge hostage.
The full command surface: [basic-memory CLI](../reference/basic-memory-cli.md). The
end-to-end path: [personal setup in 5 minutes](../tutorials/personal-5-minutes.md).
