# brainbag

A portable knowledge layer: one local-first Markdown store that **every AI tool
you use can read and write**, so what you learn in one place follows you to the
next. The store is [basic-memory](https://github.com/basicmachines-co/basic-memory)
(AGPL-3.0, free, local) — plain Markdown notes in `~/basic-memory`, exposed over
[MCP](https://modelcontextprotocol.io) and through OpenAI-compatible
`search`/`fetch` tools. This repo is the setup kit that makes installing and
wiring it reproducible on a new machine with one command.

Why: your context lives trapped inside each tool — Claude's memory, ChatGPT
Memory, Cursor's rules — and none of them export to the others. basic-memory
replaces those silos with files you own: any MCP-speaking client shares the one
brain, semantic recall surfaces the right note even when keywords don't match,
and with no AI client at all the store is still just a folder of Markdown you
can read, edit, and grep.

## What's in the kit

| File | Purpose |
|---|---|
| `install.sh` | Idempotent installer: uv, basic-memory, Claude Code wiring |
| `configs/` | Per-client wiring templates, each headed with where it lands on disk |
| `AGENTS.md` | Memory conventions for any agent — copyable into other repos |
| `README.md` | This manual |
| `seed/` | The built-in manual note the installer drops into your vault |
| `src/`, `src-tauri/` | PT desktop app: a three-pane viewer over the vault (Tauri 2 + React) — see [How to use it](#how-to-use-it) |
| `server/` | Hosted, multi-user knowledge graph service (Next.js + Drizzle/SQLite) — dev setup below |

## 5-minute setup

On macOS or Linux (Windows untested — see Limitations):

```bash
git clone https://github.com/henrihjm/brainbag.git
cd brainbag
./install.sh
```

The installer runs five idempotent steps — every one checks before acting, so
re-running is safe:

1. **uv** — found on PATH, or installed via the official
   [astral.sh/uv](https://docs.astral.sh/uv/) script.
2. **basic-memory** — `uv tool install basic-memory --prerelease=allow`
   (skipped if already installed). Binaries land in `~/.local/bin` — make sure
   that directory is on your PATH (re-open your shell if unsure).
3. **Claude Code** — wires the MCP server automatically via
   `claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp`
   when the `claude` CLI is present; otherwise prints that exact command for
   you to paste later.
4. **Remaining clients** — prints pointers to `configs/`.
5. **Seed the vault** — creates `~/basic-memory` and copies
   `seed/how-to-use-brainbag.md` into it (never overwriting an existing copy),
   so every connected tool can answer *"how do I use brainbag?"* from day one.
   It then suggests an `about-me.md` so your tools have something personal to
   recall.

Then paste the remaining client configs from `configs/` — each file states
where it lives on disk. Two minutes total; the store needs no server process,
each client spawns the MCP server on demand.

## How to use it

Setup done? This is the day-to-day loop. The same guide is built into the
desktop app (the **How to use** button) and into your vault as the note
`how-to-use-brainbag.md`, so any connected tool can recite it.

### 1. Check the wiring

```bash
claude mcp list          # expect a line for basic-memory
ls ~/basic-memory        # expect how-to-use-brainbag.md
```

No `basic-memory` line means the tool has no memory and will not say so.
Re-run `./install.sh` (idempotent) or paste the template from `configs/`.

### 2. Save something

In any connected tool, ask in plain language. The tool calls `write_note` and
a `.md` file appears in the vault:

- *"Remember that I prefer pnpm over npm."*
- *"Make a note of this decision and why we rejected the alternatives."*
- *"Save what we learned about the auth bug as a note."*

With the [Claude Code plugin](#claude-code-plugin-add-on) installed,
`/basic-memory:remember` does the same in one command. `AGENTS.md` tells agents
what belongs in memory (decisions with their *why*, learnings, preferences,
project context) and what does not (secrets, task noise, anything already in
the repo).

### 3. Recall it anywhere

Open a different tool, or a fresh session, and ask:

- *"What do you know about me?"*
- *"What did we decide about the vault format?"*
- *"Search my notes for the deploy checklist."*

Search is semantic as well as full-text (see [Semantic search](#semantic-search)),
so the note comes back even when the words differ. Agents that follow
`AGENTS.md` search before asking you something you may already have told
another tool.

### 4. Browse in the desktop app

PT is a three-pane viewer over the vault. From the repo root:

```bash
npm install
npm run dev              # plain browser: http://localhost:5173
npm run tauri dev        # native macOS window (needs the Rust toolchain)
```

On first launch, accept the suggested `~/basic-memory` or type another folder.
Then:

| Pane | What it does today |
|---|---|
| Left | Search box filters titles; folders mirror vault subfolders; tag chips come from each note's `tags:` frontmatter. **Refresh** re-reads the folder after a tool or editor writes. |
| Center | The selected note's Markdown, read-only. |
| Right | Three-step getting-started summary and the **Open the full guide** button. |

In-app editing, body search, MCP client detection, and the live activity feed
are follow-up work; the panels say so rather than pretend. Browser mode uses a
read-only dev backend in `vault-dev-server.ts`; set `PT_VAULT_DIR` to start it
on a different folder.

### 5. Edit and sync

The vault is plain files. Open `~/basic-memory` in Obsidian, VS Code, or any
editor and edit away — keep the frontmatter `title` and `tags` if you want the
app and the tools to see them. Put the folder under git or any file sync to
carry it across machines (see [Syncing](#syncing-the-store-across-machines)).

### If something is off

| Symptom | Fix |
|---|---|
| A tool never remembers anything | Its MCP config is missing; check `claude mcp list` or the client's config file from `configs/`. |
| `uv`/`uvx` fails resolving dependencies | Add `--prerelease=allow`; it is required on every command that touches basic-memory. |
| The app says the vault folder was not found | `mkdir -p ~/basic-memory`, or pick another folder. |
| A note a tool just wrote is not listed | Press **Refresh**; then confirm the tool points at the folder shown at the bottom of the left pane. |
| Newly installed commands not found | `~/.local/bin` must be on your PATH; re-open the shell. |

## Per-tool integration

| Tool | Wiring | Capture | Recall | Day one? |
|---|---|---|---|---|
| Claude Code | `claude mcp add` (installer does it) + plugin add-on | AI writes notes; `/basic-memory:remember`; pre-compaction checkpoints | Session-start briefing pulls your context in | Yes |
| Claude Desktop | `claude_desktop_config.json` | AI writes notes as you talk | Semantic + full-text search via MCP tools | Yes |
| Cursor | `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global) | Agent writes notes during tasks | Same MCP tools | Yes |
| Codex CLI | `~/.codex/config.toml` | Agent writes notes during tasks | Same MCP tools | Yes |
| VS Code | `mcp.json` (`"servers"` key) | Agent writes notes during tasks | Same MCP tools | Yes |
| ChatGPT | Connector to Basic Memory Cloud (see below) | Ask it to remember a note | Same store via `search`/`fetch` | Yes, via cloud |
| You (no AI) | Editor, Obsidian, git | Edit the Markdown directly | Grep it, graph it, read it | Yes |

A client with no MCP support and no connector gets nothing, silently — the
table is the checklist. Without the plugin, Claude Code still reads and writes
the store; it just skips the briefings and checkpoints.

## Semantic search

basic-memory's hybrid search (full-text + vector, FastEmbed embeddings) is
**on by default when its semantic dependencies are available** — they ship in
the standard install. Force it either way with:

```bash
export BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true   # or false to disable
```

The embedding model downloads on first use. **Cross-encoder reranking is off
by default** (it adds latency and a first-run model download):

```bash
export BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true
export BASIC_MEMORY_RERANKER_ENABLED=true
```

Default reranker is `jinaai/jina-reranker-v1-tiny-en`; a LiteLLM-hosted
reranker is also supported. Full configuration:
[upstream semantic-search guide](https://github.com/basicmachines-co/basic-memory/blob/main/docs/semantic-search.md).
Intel Mac note: FastEmbed needs an ONNX Runtime pin there (`onnxruntime<1.24`)
or the OpenAI embedding provider — see the guide's platform table.

## ChatGPT path

ChatGPT cannot join the stdio wiring the other clients use — it connects over
HTTPS. The zero-config path is **Basic Memory Cloud**: in ChatGPT, connect the
**Basic Memory Cloud** plugin from the plugin directory (no Developer mode
needed), or add a custom MCP connector with server URL
`https://cloud.basicmemory.com/mcp` under Developer mode. Notes you sync to
the cloud are what ChatGPT sees.

A **fully local** store needs a publicly reachable endpoint for ChatGPT's
connector — expose it through a tunnel if you go that route. Exact steps:
[upstream ChatGPT integration guide](https://docs.basicmemory.com/integrations/chatgpt/).

## Claude Code plugin add-on

With the MCP server connected (the installer does this), add the plugin for
session-start briefings, pre-compaction checkpoints, and the `/basic-memory:*`
commands:

```bash
claude plugin marketplace add basicmachines-co/basic-memory
claude plugin install basic-memory@basicmachines-co
```

Note: upstream's README now shows `bm install claude-code` for this, but that
subcommand does not exist in the release you get today (verified against
basic-memory 0.23.2, September 2026) — the `claude plugin` commands above are
the working path until a newer release ships it.

## Bringing old context over

Vendor-native memories don't migrate themselves — there is no live sync from
Claude's or ChatGPT's built-in memory. What exists:

- `bm import claude` — imports conversations from a Claude JSON export.
- `bm import chatgpt` — imports conversations from a ChatGPT JSON export.

Otherwise, seed the store as you go: new decisions and learnings go into
notes, and old context gets re-captured when it next matters.

## Syncing the store across machines

The store is a folder of Markdown: put `~/basic-memory` under git (or
Syncthing, or any file sync) and push it like a notes repo. No server holds
state; each machine's clients read the same files. The optional paid
[basic-memory cloud](https://basicmemory.com) adds hosted sync and mobile
access, but nothing in this kit requires it.

## Limitations

- **No vendor-memory migration.** Built-in Claude/ChatGPT memories can't be
  exported wholesale; only the JSON-conversation imports above exist. You seed
  the store as you go.
- **Python 3.12+ via uv.** The local install needs uv; `--prerelease=allow`
  must appear on **every** `uv`/`uvx` command that touches basic-memory, or
  dependency resolution silently ages out.
- **Windows untested.** The installer targets macOS/Linux. uv itself supports
  Windows, but paths in `configs/` are shown in macOS/Linux form — flag it if
  you need Windows wiring.
- **First-use model downloads.** Semantic search and reranking download their
  models on first use; disable both for a strictly offline start.
- **Silent no-op clients.** A tool with neither MCP nor the ChatGPT connector
  simply has no memory — nothing errors; check the table above.

## Hosted service (`server/`)

The PT hosted knowledge layer — a multi-user web app and MCP endpoint where
each person gets a private knowledge graph — lives in `server/` as a Next.js
(App Router, TypeScript) service with Drizzle ORM over SQLite. It is an
independent toolchain from the desktop kit above; CI (`.github/workflows/service.yml`)
runs lint, typecheck, and tests for it on every PR.

Requires Node.js 20 (pinned in `server/.nvmrc`):

```bash
cd server
npm install
npm run dev        # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint (Next defaults + Prettier) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest suite |
| `npm run format` | Prettier write |
| `npm run db:generate` | Generate Drizzle migrations from `src/db/schema.ts` |

Storage is a SQLite file (default `./data/pt.db`, override with
`DATABASE_URL` — see `server/.env.example`). The database schema and first
migrations land with the schema PR.

## Verification

CI runs `shellcheck install.sh` and `bash -n install.sh` on every change. The
snippets in `configs/` are kept diffed against the official basic-memory
README (fetched 2026-09-24); an MCP handshake spot-check (`basic-memory mcp`
answers an `initialize` request) was run against the same release, 0.23.2.

The real acceptance test is yours: run `./install.sh` locally, seed a note in
`~/basic-memory`, open Claude Code, and ask *"what do you know about me?"* —
your context should come back at you.
