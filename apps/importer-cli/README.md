# brainbag-import

`brainbag-import import` brings existing notes into a Basic Memory store, shows
progress, previews every write with `--dry-run`, and can reverse a run with
`brainbag-import undo`. Spec: "Import everything" (art_nax4Okr5).

The package lives at `apps/importer-cli/` — beside, not inside, the Rust
store-tooling crate at `cli/` and the Go CLI at `cmd/brainbag`, whose binaries
already own the `brainbag` name.

This package is the **framework**: the importer contract, the shared
plan → dry-run → execute → record pipeline, the native direct-write path, the
manifest/undo machinery, and preflight. The seven importers (obsidian, notion,
keep, apple-notes, chatgpt, claude, md) are separate PRs; tests prove the
framework with a synthetic importer.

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

## Sources

Importers ship one PR at a time. Shipped so far:

| Source | Input | Behavior |
| ------ | ----- | -------- |
| `notion` | Notion "Markdown & CSV" export zip | Id-suffixed names stripped; double-wrapped and `Part-N.zip` archives unwrapped; database CSVs skipped and reported |

### notion

```sh
brainbag-import import notion ~/Downloads/Export-….zip --dry-run   # preview every write
brainbag-import import notion ~/Downloads/Export-….zip [--folder Notion]
```

- Every page `.md` becomes a note; subpage folders become store folders
  (default: the store root, `--folder` to nest under one folder).
- Notion's ` <32-hex-id>` suffixes are stripped from file and folder names;
  same-titled pages in one folder get `(1)`, `(2)`… suffixes.
- Double-wrapped exports (a UUID-named zip inside the zip) and multi-part
  `Part-N.zip` exports are unpacked automatically; collisions across parts are
  deduplicated.
- Database exports are CSVs — skipped and reported with counts (v1 non-goal).
- `__MACOSX/` and AppleDouble `._` noise entries are skipped; a page that is
  not valid UTF-8 fails the import with the offending page named, before any
  write.

## Layout

- `src/types.ts` — the `Importer` contract (`plan`/`run`, `ProgressSink`, plan/manifest shapes).
- `src/pipeline.ts` — the shared phases: preflight → plan → dry-run exit → execute → record.
- `src/executor.ts` — native write path: store-traversal guard, existence checks,
  sha256 checksums, backups; importers call it from `run()`.
- `src/undo.ts` — manifest-backed restore.
- `src/bm.ts` — `bm` discovery + best-effort `bm reindex --search` after imports.
- `src/bin.ts` — the `brainbag-import` bin; `src/cli.ts` — dispatch with injected deps
  (tests drive `runCli` directly, no process spawn).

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
