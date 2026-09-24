---
title: "Limitations"
description: "The five honest limitations, in full sentences — linked from every page's navigation on purpose."
order: 13
source: "README § Limitations"
---

Every claim on this site adapts the README, and these five limits are part of
that deal. This page sits in every page's navigation for the same reason the
comparison table warns about silent no-ops: the limits are the checklist.

## No vendor-memory migration

Built-in Claude and ChatGPT memories can't be exported wholesale — there is
no live sync from either vendor's built-in memory. The only paths in are the
JSON-conversation [imports](/docs/import). You seed the store as you go.

## Python 3.12+ via uv

The local install needs uv, and `--prerelease=allow` must appear on **every**
`uv`/`uvx` command that touches basic-memory, or dependency resolution
silently ages out. The wiring snippets on the connect pages already carry the
flag — keep it if you edit them.

## Windows untested

The installer targets macOS/Linux. uv itself supports Windows, but the paths
in the wiring templates are shown in macOS/Linux form — flag it if you need
Windows wiring.

## First-use model downloads

Semantic search and reranking download their models on first use; disable
both for a strictly offline start
([Semantic search](/docs/semantic-search)).

## Silent no-op clients

A tool with neither MCP support nor the ChatGPT connector simply has no
memory — nothing errors. The [comparison table](/#comparison) is the
checklist.
