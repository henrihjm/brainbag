---
title: "Importing old context"
description: "bm import claude and bm import chatgpt — and why vendor memories don't migrate themselves."
order: 10
source: "README § Bringing old context over"
---

Vendor-native memories don't migrate themselves: there is **no live sync**
from Claude's or ChatGPT's built-in memory, and no wholesale export path.
What exists is conversation imports from the vendors' own JSON exports:

- `bm import claude` — imports conversations from a Claude JSON export.
- `bm import chatgpt` — imports conversations from a ChatGPT JSON export.

Run either with `--help` to see the options (file paths, destination folder).

## Otherwise, seed as you go

New decisions and learnings go into notes, and old context gets re-captured
when it next matters. The [memory conventions](/docs/conventions) page is the
template for what to write down.

This is the first of the five
[limitations](/docs/limitations#no-vendor-memory-migration), and the honest
headline: the memories your tools built inside their own silos stay there.
