---
title: "Syncing across machines"
description: "The store is a folder of Markdown — git, Syncthing, or any file sync. Cloud is optional."
order: 11
source: "README § Syncing the store across machines"
---

The store is a folder of Markdown: put `~/basic-memory` under git (or
Syncthing, or any file sync) and push it like a notes repo. No server holds
state; each machine's clients read the same files.

## The optional paid path

The paid [basic-memory cloud](https://basicmemory.com) adds hosted sync and
mobile access. It is optional — nothing in this kit requires it. The kit's
wiring, search, and imports all work against the folder you own.

## Shared team stores

For shared team knowledge, the kit's team spaces are a separate pattern: a
separate git repo registered as its own basic-memory project, with per-topic
review gates. See "Team spaces" in the
[repository README](https://github.com/henrihjm/brainbag#team-spaces).
