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

## Status

v1 core: lenient store reader (frontmatter, wikilinks, observations), shared data
model, freshness scoring, and the `brainbag freshness` / `brainbag review` commands.
Archive, duplicate detection, contradiction detection, the weekly health report, and
the MCP server land in the following PRs.
