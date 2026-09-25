---
title: How to use brainbag
type: note
permalink: how-to-use-brainbag
tags:
  - brainbag
  - getting-started
---

# How to use brainbag

brainbag is a portable knowledge layer: one folder of Markdown notes (this
vault, usually `~/basic-memory`) that every AI tool you use reads and writes
through basic-memory over MCP. Tell one tool something once and the others can
recall it. This note is the built-in manual; it was seeded by `install.sh` and
you can edit or delete it freely.

## Save something

In any connected tool, ask in plain language:

- "Remember that I prefer pnpm over npm."
- "Make a note of this decision and why we rejected the alternatives."
- "Save what we learned about the auth bug as a note."

The tool calls `write_note` and a `.md` file appears in this folder. In Claude
Code with the plugin installed, `/basic-memory:remember` does the same.

## Recall it anywhere

Open a different tool, or a fresh session, and ask:

- "What do you know about me?"
- "What did we decide about the vault format?"
- "Search my notes for the deploy checklist."

Search is semantic as well as full-text, so notes come back even when the
words differ.

## Browse and edit

- The PT desktop app (`npm run dev` or `npm run tauri dev` in the brainbag
  repo) lists every note here with folders and tags. Press Refresh after a
  tool writes.
- Open this folder in Obsidian, VS Code, or any editor. Plain files, no lock-in.
- Put the folder under git or any file sync to carry it across machines.

## Observations

- [fact] The vault is plain Markdown; frontmatter `title` and `tags` drive what the app shows.
- [convention] One topic per note, short noun-like titles, `[category]` observations, `[[wikilinks]]` between notes.
- [convention] Prefer updating an existing note over creating a near-duplicate; search first.
- [gotcha] Every `uv` / `uvx` command that touches basic-memory needs `--prerelease=allow`.
- [gotcha] A tool with no MCP entry for basic-memory has no memory and never says so; check `claude mcp list`.
- [tip] Ask a connected tool "how do I use brainbag?" and it will find this note.

## Relations

- documents [[AGENTS.md conventions]]
- relates_to [[About me]]
