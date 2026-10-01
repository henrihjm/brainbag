# Formats

> **Layer: the convention is kit, the semantics are engine** — the note conventions live in
> [AGENTS.md](../../AGENTS.md), copyable into any repo. How notes are parsed, indexed, and
> rewritten is upstream [basic-memory](https://github.com/basicmachines-co/basic-memory)
> behavior, pinned to release **0.23.2** here, with the upstream
> [knowledge-format docs](https://docs.basicmemory.com/concepts/knowledge-format/) canonical.
> Where upstream and this page disagree, upstream wins.

## The convention

A note is one topic in one Markdown file with YAML front matter. The kit's conventions
([AGENTS.md](../../AGENTS.md), §Style):

- **Titles** are short and noun-like. The engine derives a **kebab-case permalink** from the
  title (`auth-flow-decisions`); a `permalink:` field in front matter pins one explicitly and
  is authoritative (upstream 0.23.2 behavior) — every example note in these docs pins one.
- **Observations** are one-liners with a `[category]` prefix — short categories like
  `[decision]`, `[preference]`, `[context]`:
  `- [decision] Chose basic-memory over the official MCP memory server`.
- **Relations** connect notes with wikilinks so the graph compounds:
  `- relates_to [[Portable Knowledge Layer]]`.
- **Prefer updating an existing note** over spawning near-duplicates, and keep one topic per
  note — if a note sprawls, split it and link the pieces.

Nothing enforces any of this — it is a convention, and that is the design. Notes are plain
files (see [The store](the-store.md)), so any tool that writes Markdown writes valid notes. A
note following the convention, written and read back with nothing but `cat`:

```bash exec
cat > ~/basic-memory/auth-flow-decisions.md <<'EOF'
---
title: Auth Flow Decisions
type: note
permalink: auth-flow-decisions
---

Decisions and rejected options for the auth-flow rewrite.

- [decision] Chose basic-memory over the official MCP memory server
- relates_to [[Portable Knowledge Layer]]
EOF
cat ~/basic-memory/auth-flow-decisions.md
```

```expect
exit: 0
contains: permalink: auth-flow-decisions
contains: [decision]
```

## Where the semantics live

The format's **semantics** — how front matter is parsed and preserved when the engine
rewrites a file, which fields mean what, how wikilinks resolve, how observations feed the
index — belong to upstream basic-memory (cited at 0.23.2), and the
[knowledge-format docs](https://docs.basicmemory.com/concepts/knowledge-format/) are
canonical for them.

brainbag ships no note-file engine of its own: nothing the kit installs or wires rewrites
your notes. The desktop scaffold contains the beginnings of an in-repo vault engine
(frontmatter round-trip behind a VaultClient adapter), but that work is deferred, not
shipped — nothing in a released surface runs it. Treat the upstream engine (0.23.2) as the
only thing that reads and writes your notes besides you.

## In practice

Agents follow these conventions because [AGENTS.md](../../AGENTS.md) says so — the file is
the contract: drop it into a repository and that repo's agents write notes that search well
and link together. The capture and recall flows that use it:
[personal setup](../tutorials/personal-5-minutes.md); bringing existing knowledge into these
formats: [migration](../tutorials/migration.md).
