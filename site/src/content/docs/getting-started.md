---
title: "Getting started"
description: "Install the kit and wire your first AI tool in about five minutes."
order: 1
source: "README § 5-minute setup"
---

brainbag is a setup kit, not a service: one command turns a Mac or Linux
machine into a place where every AI tool you use reads and writes one
local-first Markdown store. The store is
[basic-memory](https://github.com/basicmachines-co/basic-memory) — plain
Markdown in `~/basic-memory`, exposed over MCP.

## Prerequisites

- **macOS or Linux.** Windows is untested — the installer targets macOS/Linux
  (see [Limitations](/docs/limitations#windows-untested)).
- **Git.** The kit installs by cloning this repository; there is no
  `curl | bash` installer.
- **`~/.local/bin` on your PATH.** Everything the installer adds lands there;
  it edits your shell profile, so re-open your shell if unsure.
- **The `claude` CLI is optional.** With it, the installer wires Claude Code
  for you; without it, step 3 prints the wiring command instead of running it.

## The command

```bash
git clone https://github.com/henrihjm/brainbag.git
cd brainbag
./install.sh
```

## What the installer does

Five idempotent steps — every one checks before acting, so re-running is safe:

1. **uv** — found on PATH, or installed via the official
   [astral.sh/uv](https://docs.astral.sh/uv/) script.
2. **basic-memory** — `uv tool install basic-memory --prerelease=allow`,
   skipped if already installed. Binaries land in `~/.local/bin`.
3. **Claude Code** — runs
   `claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp`
   when the `claude` CLI is present; otherwise prints that exact command for
   you to paste later.
4. **Remaining clients** — prints pointers to `configs/`, the templates each
   [Connect](/docs/connect/claude-code) page expands.
5. **Seed note** — prints how to create `~/basic-memory/about-me.md` so your
   tools have something to recall.

When the checkout ships the launcher and its corpus, the installer also
installs them (`brainbag demo` seeds an example store in
`~/basic-memory-demo`) and prints pointers for optional team spaces. Neither
is required.

## Then wire the rest

Paste the remaining client configs from the Connect pages — each states
exactly where its file lives on disk. Two minutes total:
[Claude Desktop](/docs/connect/claude-desktop),
[Cursor](/docs/connect/cursor), [Codex CLI](/docs/connect/codex),
[VS Code](/docs/connect/vscode), [ChatGPT](/docs/connect/chatgpt).

## No server process

The store needs no server process: each client spawns the MCP server on
demand, over stdio. Nothing runs in the background unless you ask it to.

## The acceptance test

Open Claude Code and ask *"what do you know about me?"* — your context should
come back at you. That is the whole test.

## About a hosted version

A hosted multi-user service — a web app and MCP endpoint where each person
gets a private knowledge graph — is in the works. It is a scaffold today;
nothing in the kit depends on it.
