---
title: Auth flow decisions
permalink: auth-flow-decisions
type: note
created: '2026-09-24T10:30:00.000000Z'
updated: '2026-09-24T11:00:00.000000Z'
tags:
- decisions
- auth
---
# Auth flow decisions

- [decision] Chose basic-memory over the official MCP memory server
- [preference] Plain Markdown over any database — files stay human-editable
- relates_to [[Portable Knowledge Layer]]

Chose basic-memory because the files stay plain Markdown and every MCP client
can read them. Claude Desktop and Cursor share the same store.
