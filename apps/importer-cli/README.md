# brainbag-import

`brainbag-import import` brings existing notes into a Basic Memory store, shows
progress, previews every write with `--dry-run`, and can reverse a run with
`brainbag-import undo`. Spec: "Import everything" (art_nax4Okr5).

The package lives at `apps/importer-cli/` — beside, not inside, the Rust
store-tooling crate at `cli/` and the Go CLI at `cmd/brainbag`, whose binaries
already own the `brainbag` name.

This package is the **framework**: the importer contract, the shared
plan → dry-run → execute → record pipeline, the native direct-write path, the
manifest/undo machinery, and preflight. The **apple-notes** importer ships on
this branch; the remaining sources (obsidian, notion, keep, chatgpt, claude, md)
land as separate PRs. Tests prove the framework with a synthetic importer and
the real Apple Notes parser against a committed fixture.

## Commands

```text
brainbag-import import <source> <path> [--folder <name>] [--dry-run] [--overwrite]
brainbag-import undo [<import-id>] [--dry-run]   # defaults to the most recent import
```

- Exit 0 on success, including "nothing to do" reports; non-zero with an
  actionable message on bad input. Validation completes before any write.
- Conflict policy: an existing note is **skipped and reported**; `--overwrite`
  updates in place after backing up the pre-import bytes.
- Every import writes a manifest to `~/.local/state/brainbag/manifests/`
  (backups under `backups/`) — never inside the store, so bm does not index
  them. `undo` deletes files the import created, restores updated files
  byte-for-byte, and marks the manifest consumed; a second undo is an honest
  no-op (non-zero). Empty parent dirs left by deleted notes are pruned
  best-effort (`rmdir` cannot touch non-empty dirs).

## Layout

- `src/types.ts` — the `Importer` contract (`plan`/`run`, `ProgressSink`, plan/manifest shapes).
- `src/pipeline.ts` — the shared phases: preflight → plan → dry-run exit → execute → record.
- `src/executor.ts` — native write path: store-traversal guard, existence checks,
  sha256 checksums, backups; importers call it from `run()`.
- `src/undo.ts` — manifest-backed restore.
- `src/bm.ts` — `bm` discovery + best-effort `bm reindex --search` after imports.
- `src/apple-notes/` — the Apple Notes importer (see "Apple Notes importer" below).
- `src/bin.ts` — the `brainbag-import` bin; `src/cli.ts` — dispatch with injected deps
  (tests drive `runCli` directly, no process spawn).

## Apple Notes importer

```sh
brainbag-import import apple-notes ~/Library/Group\ Containers/group.com.apple.notes
```

Reads Apple Notes' SQLite store and writes one Basic Memory note per Apple
note, placed under `<account>/<folder>/` (e.g. `iCloud/Notes/Grocery list.md`,
nested folders included). Note bodies — gzip-compressed protobuf
(`com.apple.notes.ICNote`) — render to Markdown: headings, checklists
(`- [ ]` / `- [x]`), dot and numbered lists, bold, links, block quotes, and
monospaced runs (code fences). Attachment runs become `[attachment: …]`
placeholders; binaries are not copied (v1 non-goal).

- **Platform gate:** the live container path is only readable on macOS. On any
  other platform the importer exits with a clear "requires macOS" message
  *before* parsing anything. The parser itself is cross-platform and fully
  tested on Linux CI against the committed sanitized fixture
  (`test/fixtures/apple-notes/`, regenerate with `node test/fixtures/apple-notes/generate.mjs`).
- **Skips are reported, never silent:** locked notes (encrypted at rest),
  notes in **Recently Deleted**, notes with no stored body, and notes whose
  body fails to decode all appear in the plan and summary with reasons.
- Same-title notes in one folder get deterministic `(2)`, `(3)`… suffixes.
- Frontmatter carries `title`, `type: note`, `tags: [apple-notes]`, and the
  note's Core Data timestamps as UTC `created`/`modified`.

## Development

```sh
npm install
npm run lint && npm run typecheck && npm test && npm run build
```

Tests use only temp dirs — no real store or `bm` needed, because preflight and
reindex are injected. The one exception is `test/bm-smoke.test.ts`, which
spawns a real `bm` when one is on PATH (CI installs it) and therefore requires
`BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=false` so nothing downloads an embedding
model.
