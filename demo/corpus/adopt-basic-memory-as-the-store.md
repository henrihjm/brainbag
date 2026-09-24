---
title: Adopt basic-memory as the store
type: decision
tags: [infrastructure, storage]
permalink: adopt-basic-memory-as-the-store
created: 2026-08-14
modified: 2026-09-02
---
## Context
We need one knowledge store every AI client can read and write. Options were the official MCP memory server and basic-memory.

## Decision
- [decision] Chose basic-memory over the official MCP memory server

## Consequences
Notes are plain Markdown in `~/basic-memory` — portable, greppable, and owned by the user. We inherit upstream schema changes.

- relates_to [[portable-knowledge-layer]]
- relates_to [[maya-okafor]]
