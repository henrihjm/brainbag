# brainbag-import

`brainbag-import import` brings existing notes into a Basic Memory store, shows
progress, previews every write with `--dry-run`, and can reverse a run with
`brainbag-import undo`. Spec: "Import everything" (art_nax4Okr5).

The package lives at `apps/importer-cli/` — beside, not inside, the Rust
store-tooling crate at `cli/` and the Go CLI at `cmd/brainbag`, whose binaries
already own the `brainbag` name.

This package is the **framework**: the importer contract, the shared
plan → dry-run → execute → record pipeline, the native direct-write path, the
manifest/undo machinery, and preflight. Importers register in
`src/importers/registry.ts`; tests also prove the framework with a synthetic
importer.

## Importers

| Source  | Input          | Status | Behavior                                                                                                                                |
| ------- | -------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `obsidian` | Vault directory | Available | Every `.md` file becomes a note; nested folders map to store folders; wikilinks and frontmatter pass through verbatim. `.obsidian/`, `.trash/`, and other hidden entries are skipped; non-Markdown assets are reported skipped with counts. |

```sh
# Preview exactly what an import will write, before writing anything:
brainbag-import import obsidian ~/Notes/MyVault --dry-run

# Import into the store (existing notes are skipped and reported):
brainbag-import import obsidian ~/Notes/MyVault

# Nest the import under a store subfolder:
brainbag-import import obsidian ~/Notes/MyVault --folder Obsidian
```

The remaining sources (notion, keep, apple-notes, chatgpt, claude, md) land in
separate PRs.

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
- `src/importers/` — the built-in importers; `registry.ts` maps source ids to them.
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
