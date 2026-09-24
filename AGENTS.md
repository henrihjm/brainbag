<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->


# AGENTS.md — Memory Conventions

Instructions for any AI agent working in this repository (Claude Code, Cursor,
Codex, VS Code, Gemini-class IDE agents — anything with MCP). This file is
**copyable**: other repositories can drop it in verbatim to opt their agents
into the same knowledge layer.

## The store

Your personal knowledge base is [basic-memory](https://github.com/basicmachines-co/basic-memory),
exposed over MCP (server name: `basic-memory`). It lives **outside this repo**,
at `~/basic-memory`, as plain Markdown. It is not versioned here — do not
commit it, and do not try to read repo-relative paths to find it. Notes are
human-editable: the user can and does edit them directly (Obsidian, any
editor), and git-syncs the folder across machines.

## What belongs in memory

Write it down when it will matter in a conversation you will not be part of:

- **Decisions** — what was chosen, and the *why* (rejected options included;
  a decision without its reasoning will be re-litigated later).
- **Learnings** — bugs found and their root causes, non-obvious behavior,
  workarounds, "this tool quietly does X" facts.
- **Preferences** — the user's stated conventions, tastes, and workflow rules
  (tools, naming, style, "never do X").
- **Project context** — goals, key people and systems, current state, open
  threads worth resuming.

**What does not belong:** secrets, tokens, credentials, anything sensitive;
task-list noise; anything already durable in the repo itself (code, README,
specs). Memory is for context that has no other home.

## Style

- **Titles** are short and noun-like; basic-memory derives a kebab-case
  permalink (e.g. `auth-flow-decisions`) from the title. Link to notes with
  `[[wikilinks]]` so the graph compounds.
- **Observations** are one-liners with a `[category]` prefix:
  `- [decision] Chose basic-memory over the official MCP memory server`.
- **Relations** connect notes:
  `- relates_to [[Portable Knowledge Layer]]`.
- Prefer **updating an existing note** over spawning near-duplicates; search
  first (below), then write.
- One topic per note. If a note is sprawling, split it and link the pieces.

## Search before asking

Before asking the user something they may have already told you — their
preferences, a past decision, how a system works — **search the store first**:
`search_notes` (semantic + full-text) or `recent_activity` for a quick
orientation at session start. Only ask when the search comes up empty or
ambiguous. This is the entire point of the layer: knowledge that transfers.

## Capture commands

- `/basic-memory:remember` — capture a learning (with the Claude Code plugin
  installed).
- Otherwise, ask for a note in plain language ("make a note of this decision")
  and the agent calls `write_note`; check the result and confirm the permalink.
- The user may also just paste Markdown into `~/basic-memory` — it counts.
- At session end, capture anything the next session would regret losing.

## Hygiene

- Re-check before re-writing: if a note with the same permalink exists,
  `edit_note` instead of duplicating.
- Dates and "as of" context in notes go stale — when a note contradicts
  reality, fix the note, not just the conversation.
- The store is the user's; write to it, never delete or restructure without
  being asked.
