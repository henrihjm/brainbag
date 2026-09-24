# brainbag-hygiene

Memory hygiene engine for [brainbag](https://github.com/henrihjm/brainbag): keeps the
basic-memory Markdown store cleaner under use — the store should get cleaner the more
it is used, not messier.

The engine reads `~/basic-memory` directly — plain Markdown with YAML frontmatter. It
never deletes notes: every store mutation is previewable first, reversible after, and
the files are the only store (no second database).

## Install

```sh
uv tool install -e .
```

## Usage

```sh
# Near-duplicate candidates, most similar first (writes nothing)
brainbag duplicates find

# Side-by-side preview of pair 1: frontmatter union, per-section diff,
# and the exact apply commands (writes nothing)
brainbag duplicates preview 1

# Merge pair 1, keeping note 'a': the winner is untouched, the loser is
# marked `status: merged` + `merged_into: <winner permalink>` and stays in
# the store (never deleted). --dry-run prints only the frontmatter delta.
brainbag duplicates apply 1 --pick a

# Reversible archive (dry-run by default; add --apply to write)
brainbag archive <permalink>
```

Detection is conservative (default similarity threshold 0.8) and purely
read-only. `archive` and `duplicates apply` print the exact frontmatter delta
before anything is written; `--store` points at a non-default store root.

## Status

v1 core: lenient store reader (frontmatter, wikilinks, observations), shared data
model, CLI scaffold, reversible archive, and duplicate detection with merge
preview. Freshness scores, review suggestions, contradiction detection, the
weekly health report, and the MCP server land in the following PRs.
