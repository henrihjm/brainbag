# Migration

**Layer: engine** — imports and verification are [basic-memory](https://github.com/basicmachines-co/basic-memory) CLI commands, documented as consumed at pinned version **0.23.2**; upstream's import docs are canonical for anything beyond the subset used here. The kit's role is upstream of this page: [Installing brainbag](../reference/install.md) puts the `basic-memory`/`bm` CLI on PATH.

You can bring existing knowledge into the store three ways: import a ChatGPT or Claude export, import a `memory.json` file, or drop an existing Markdown folder into the store. Then verify with `doctor` and `status`.

## Before you start

- Imports read **the file you pass them** — there is no live sync from Claude's or ChatGPT's built-in memory, and vendor memory/profile data is not ingested.
- In 0.23.2 the import commands have **no dry-run** and no per-import project flags; they use the current project configuration and write real notes. The examples below run against a scratch store ([the contract](../reference/dev-commands.md#executable-doc-examples)); on your machine they run against yours.
- Re-importing the same file reuses its note paths (0.23.2) — an accidental double import updates rather than duplicates.

## Initialize the index (executable)

Imports and verification report through the project index, which exists once the MCP server has run — on your machine, any wired client launch does it; here, the handshake:

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-tutorials","version":"0.0.0"}}}' | basic-memory mcp
```

```expect
exit: 0
contains: Basic Memory
```

## Path A — import a ChatGPT export (manual export, executable import)

Download your export from ChatGPT's settings (Data controls → Export) — **manual** — and unzip it. The import reads the `conversations.json` you pass: conversation title, timestamps, and the message mapping, rendering text and code content. A trimmed fixture stands in for a real export in CI:

```bash exec
mkdir -p ~/exports && cat > ~/exports/conversations.json <<'EOF'
[
  {
    "title": "Fixture chat about permalinks",
    "create_time": 1717000000,
    "update_time": 1717000000,
    "mapping": {
      "root": {"id": "root", "message": null, "children": ["aaa"]},
      "aaa": {"id": "aaa", "message": {"author": {"role": "user"}, "content": {"content_type": "text", "parts": ["What is a permalink?"]}, "create_time": 1717000000}, "children": ["bbb"]},
      "bbb": {"id": "bbb", "message": {"author": {"role": "assistant"}, "content": {"content_type": "text", "parts": ["A permalink is a note's stable identifier."]}, "create_time": 1717000000, "status": "finished_successfully"}, "children": []}
    }
  }
]
EOF
```

```expect
exit: 0
```

```bash exec
bm import chatgpt ~/exports/conversations.json
```

```expect
exit: 0
contains: Imported 1 conversations
```

What you should see: one Markdown transcript per conversation under `conversations/`, named by date and title — `conversations/20240529-Fixture_chat_about_permalinks.md` for this fixture — with `type: conversation` front matter and per-message headings. Chat imports do not generate observations or relations; they are transcripts. The importer ends by telling you the next step:

```bash exec
bm reindex --search
```

```expect
exit: 0
contains: Reindex complete
```

## Path B — import a memory.json file (executable)

`memory.json` is the newline-delimited entities-and-relations format (one JSON record per line); the importer writes one Markdown entity per record, with observations and outgoing relations where present:

```bash exec
mkdir -p ~/exports && printf '%s\n' '{"type":"entity","name":"Henri","entityType":"person","observations":["Prefers kebab-case permalinks"]}' '{"type":"entity","name":"Portable Knowledge","entityType":"concept","observations":["One Markdown store every AI tool can read and write"]}' '{"type":"relation","from":"Henri","to":"Portable Knowledge","relationType":"relates_to"}' > ~/exports/memory.json
```

```expect
exit: 0
```

```bash exec
bm import memory-json ~/exports/memory.json
```

```expect
exit: 0
contains: Created 2 entities
```

What you should see (aggregate counts): `Created 2 entities`, `Added 1 relations`, `Skipped 0 entities`. Each entity lands as its own Markdown note under a folder named for its entity type, relations rendered as `[[wikilinks]]`.

## Path C — point the store at an existing Markdown folder

The store is a folder of Markdown, so notes you already have need no conversion — copy them in:

```bash exec
mkdir -p ~/old-notes && printf '# Quiet Hours\n\n- [preference] No meetings before 10am\n' > ~/old-notes/quiet-hours.md && cp ~/old-notes/*.md ~/basic-memory/
```

```expect
exit: 0
```

The engine's sync brings manual files into the index the next time the server runs; the watcher adds missing front matter — a plain note gains `title`, `type: note`, and a project-prefixed `permalink` (verified against 0.23.2). The file was already yours; now it is searchable like the rest of the store.

## Verify (executable)

```bash exec
bm doctor
```

```expect
exit: 0
contains: Doctor checks passed.
```

```bash exec
basic-memory status
```

```expect
exit: 0
contains: observed files
```

What you should see: `doctor` runs the consistency checks (files observed vs. indexed, search) and reports each; `status` shows the project index, now including what the imports and the copy brought in. If something looks wrong, [the CLI reference](../reference/basic-memory-cli.md) covers both commands' quirks — notably, `status` errors until the server has run once.

## Also available, and honest caveats

- **Claude exports:** `bm import claude conversations [file]` and `bm import claude projects [file]` import chat conversations and project prompt templates/documents — defaults and flags in [the CLI reference](../reference/basic-memory-cli.md).
- **No project targeting on imports (0.23.2):** they use the current project configuration and report aggregate counts, not a per-note manifest. To land knowledge in a [team space](team-setup.md), run the import against that project's configuration.
- **Transcripts are not knowledge graphs:** chat imports carry no observations or relations — link notes with `[[wikilinks]]` after import if you want the graph to compound.
- **`bm install claude-code` does not exist in 0.23.2.** Upstream's README warns about it; client wiring is the kit's [configs/](../../configs/), not an import command.
- After any bulk import, run `bm reindex --search` once — the importer reminds you, and search quality depends on it.
