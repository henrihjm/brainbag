---
title: "Memory conventions"
description: "What belongs in the store, how notes are shaped, and the hygiene rules — copyable into any repo."
order: 12
source: "AGENTS.md"
---

The kit ships `AGENTS.md` — instructions for any AI agent working in a
repository (Claude Code, Cursor, Codex, VS Code, Gemini-class IDE agents —
anything with MCP). It is **copyable**: other repositories can drop it in
verbatim to opt their agents into the same knowledge layer. This page
publishes it as written.

## The store

Your personal knowledge base is
[basic-memory](https://github.com/basicmachines-co/basic-memory), exposed over
MCP (server name: `basic-memory`). It lives **outside the repo**, at
`~/basic-memory`, as plain Markdown. It is not versioned with the repo — do
not commit it, and do not try to read repo-relative paths to find it. Notes
are human-editable: the user can and does edit them directly (Obsidian, any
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

- `/basic-memory:remember` — capture a learning (with the
  [Claude Code plugin](/docs/plugin) installed).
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

## Team spaces (shared stores)

A team space is a separate git repo (seeded from the kit's `space/`),
registered as its own basic-memory project — never a folder inside the
personal store, and never your client's default project.

- **Search it explicitly:** pass the space name as the tools' `project`
  parameter, or search across stores with `all_projects`.
- **Changes reach the team only as commit → push branch → pull request →
  review.** Never push directly to main; the space's branch protection blocks
  it, and topic owners are named in the space's CODEOWNERS — their approval
  is the point.
- **Respect topic ownership:** write to the topics you own; propose changes
  elsewhere and let the owning reviewer approve.
- **Never commit secrets** — nothing in the space protects content once it is
  in git history. The honest limits are in the kit's
  [TRUST-MODEL.md](https://github.com/henrihjm/brainbag/blob/main/TRUST-MODEL.md).
