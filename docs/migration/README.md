# docs/migration/ — moving old context into the store

Five guides, one per source: what you can actually get out of ChatGPT Memory,
Claude memory, Notion AI, Obsidian+Copilot, and mem0, what never survives the
trip, and the exact path into `~/basic-memory`. The honest summary up front:
conversations move (for ChatGPT and Claude), vendor memory entries move only
by hand, and three sources have no importer at all.

Upstream basic-memory 0.23.2 has exactly four import commands — `import
chatgpt`, `import claude conversations`, `import claude projects`, and
`import memory-json` — and none of them reads vendor memory data. The
*Automated import (epic 16)* section in each guide is a planned brainbag
importer contract, not a command you can run today.

Every `bm` command in the guides is the basic-memory CLI this kit installs.
If you invoke it through `uv`/`uvx` instead, the standing rule:

```bash
uvx --prerelease=allow basic-memory mcp
```

`--prerelease=allow` must appear on **every** `uvx`/`uv tool` command that
touches basic-memory (it depends on a FastMCP 4 pre-release); without it the
install silently ages out.

The guides:

| Source | What migrates | Guide |
|---|---|---|
| ChatGPT Memory | Conversations via `bm import chatgpt`; memory entries by hand (the export's reported `memory.json` is unconfirmed by OpenAI) | [chatgpt.md](chatgpt.md) |
| Claude memory | Conversations and project docs via `bm import claude conversations` / `projects`; memory is in the export but only as copyable text | [claude.md](claude.md) |
| Notion AI | No AI memory exists — workspace content only, exported as Markdown & CSV and placed in the store by hand | [notion.md](notion.md) |
| Obsidian + Copilot | The vault itself — already Markdown with `[[wikilinks]]`; copy it, convert the chat notes | [obsidian-copilot.md](obsidian-copilot.md) |
| mem0 | Facts and categories via a manual `memory-json` JSONL conversion; the graph, scores, and expiry do not survive | [mem0.md](mem0.md) |

Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §1–§2 (repo conventions, probe-verified import
surface), findings-sources §1–§5 (per-source export realities) ·
retrieved 2026-09-24
