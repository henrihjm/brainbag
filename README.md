# brainbag

A portable knowledge layer: one local-first Markdown store that **every AI tool
you use can read and write**, so what you learn in one place follows you to the
next. The store is [basic-memory](https://github.com/basicmachines-co/basic-memory)
(AGPL-3.0, free, local) — plain Markdown notes in `~/basic-memory`, exposed over
[MCP](https://modelcontextprotocol.io) and through OpenAI-compatible
`search`/`fetch` tools. This repo is the setup kit that makes installing and
wiring it reproducible on a new machine with one command.

**Zero to memory in 60 seconds.** One guided command takes a fresh machine to a
personalized, searchable store that answers a question about you — seeded notes,
wired clients, and a live recall demo, timed locally end to end:

```bash
git clone https://github.com/henrihjm/brainbag.git
cd brainbag
./install.sh        # idempotent: uv, basic-memory, and the brainbag wizard
brainbag init       # pick clients, seed your memory, watch it recall you
```

The 60-second number is measured in CI, not asserted by marketing: the
[`init-e2e` job](.github/workflows/ci.yml) runs `brainbag init --yes` on a
fresh, uncached GitHub-hosted runner and the wizard itself exits non-zero when
a run exceeds 60 seconds — so the claim can't quietly rot. See
[What the 60 seconds measures](#what-the-60-seconds-measures) for exactly what
is and isn't on the clock.

Why: your context lives trapped inside each tool — Claude's memory, ChatGPT
Memory, Cursor's rules — and none of them export to the others. basic-memory
replaces those silos with files you own: any MCP-speaking client shares the one
brain, semantic recall surfaces the right note even when keywords don't match,
and with no AI client at all the store is still just a folder of Markdown you
can read, edit, and grep.

## What's in the kit

| File | Purpose |
|---|---|
| `brainbag` | The onboarding wizard: `brainbag init` (below) |
| `install.sh` | Idempotent installer: uv, basic-memory, Claude Code wiring, the wizard |
| `configs/` | Per-client wiring templates, each headed with where it lands on disk |
| `AGENTS.md` | Memory conventions for any agent — copyable into other repos |
| `README.md` | This manual |
| `src-tauri/` + `src/` | Desktop app scaffold (Tauri 2: React/TypeScript UI in `src/`, Rust shell in `src-tauri/`) |
| `apps/web/` | Web app scaffold (Next.js app shell with auth redirect; CI in `.github/workflows/app-ci.yml`) |
| `server/` | Hosted, multi-user knowledge graph service (Next.js + Drizzle/SQLite) — dev setup below |
| `extensions/raycast/` + `extensions/alfred/` | Launcher extensions — capture and recall in a keystroke from Raycast and Alfred (see [Releases](#releases)) |

> Naming: these docs standardize on **brainbag** — manifests use the `brainbag` name.

## Setup: two commands

On macOS or Linux (Windows untested — see Limitations):

```bash
./install.sh
```

The installer runs idempotent steps — every one checks before acting, so
re-running is safe: **uv** (found or installed via the official
[astral.sh/uv](https://docs.astral.sh/uv/) script), **basic-memory**
(`uv tool install basic-memory --prerelease=allow`; binaries land in
`~/.local/bin` — make sure that directory is on your PATH), **Claude Code
wiring** (`claude mcp add basic-memory -- uvx --prerelease=allow basic-memory
mcp` when the `claude` CLI is present, otherwise prints that exact command to
paste later), pointers to `configs/` for the remaining clients, a suggested
starter note, a team-space pointer, and finally it **installs the `brainbag`
wizard** to `~/.local/bin`.

Then personalize — this is the guided part:

```bash
brainbag init
```

The store needs no server process; each client spawns the MCP server on demand.

## `brainbag init`

One command from a fresh machine to a store that remembers you. It walks
through:

1. **Precheck** — verifies uv + basic-memory; missing? It offers to run
   `install.sh` (or, headless, prints the one-liner).
2. **Clients** — multi-select from the `configs/` set. `claude-code` is wired
   automatically when the `claude` CLI exists and skipped gracefully (with a
   pointer to the template) when it doesn't; the other clients print the exact
   snippet and where it lands; `chatgpt` prints the cloud path.
3. **Store location** — defaults to `~/basic-memory`; a custom path is
   registered with `basic-memory project add` + `project default` and verified
   with `project info`.
4. **Guided Q&A** — three notes seeded per `AGENTS.md` conventions:
   *Who you are* (name, role, focus), *Active projects*, *Preferences* —
   dropped as plain Markdown files and indexed with one `reindex`. Re-runs
   rewrite only the notes you explicitly re-answer (by flag or prompt) and
   leave the rest untouched — existing content is never regressed to a
   placeholder, and there are no duplicates.
5. **Import (optional)** — a folder of `.md` files (copied into the store +
   reindexed), or a ChatGPT / Claude export JSON via `basic-memory import`.
6. **Recall demo** — the wizard asks your memory *"what is \<name> working
   on?"* and prints the top hits; if search comes back empty it reads the
   seeded notes directly, then runs `basic-memory doctor`.
7. **Timing summary** — every step times itself into a per-step table ending
   with the headline line. Instrumentation is local-only: nothing you enter
   and nothing the wizard measures leaves the machine — no telemetry, full
   stop.

### Flags

Every prompt has a flag, so the whole run can be scripted:

| Flag | What it does | Default |
|---|---|---|
| `--yes` | Accept all defaults — zero prompts (this is what CI runs) | off |
| `--clients LIST` | Comma-separated from `claude-code, claude-desktop, cursor, codex, vscode, chatgpt` — or `none` | `claude-code` when the `claude` CLI is present, else `none` |
| `--store PATH` | Store location | `~/basic-memory` |
| `--name "Full Name"` | Seeded into *Who I Am* | your username |
| `--role "..."` | Seeded into *Who I Am* | `(add later)` |
| `--focus "..."` | Seeded into *Who I Am* | `(add later)` |
| `--projects "A: x; B: y"` | Semicolon-separated `name: one-liner` | none yet |
| `--preferences "..."` | How you like notes captured | `AGENTS.md` conventions |
| `--import-dir PATH` | Import a folder of `.md` files (copied into the store + reindexed) | skip |
| `--import-chatgpt PATH` | Import a ChatGPT `conversations.json` export | skip |
| `--import-claude PATH` | Import a Claude `conversations.json` export | skip |
| `--no-import` | Skip import even when a path flag is given | — |

Each prompt also honors a `BRAINBAG_*` environment variable of the same name
(`BRAINBAG_CLIENTS`, `BRAINBAG_STORE`, `BRAINBAG_NAME`, `BRAINBAG_ROLE`,
`BRAINBAG_FOCUS`, `BRAINBAG_PROJECTS`, `BRAINBAG_PREFERENCES`,
`BRAINBAG_IMPORT_DIR`, `BRAINBAG_IMPORT_CHATGPT`, `BRAINBAG_IMPORT_CLAUDE`).
Without a TTY the wizard never prompts: flags, env, and defaults only — a
stray prompt can never hang a pipeline.

### What the 60 seconds measures

**Included:** the wizard's own steps — precheck, client wiring, store
configuration, the three seeded notes, first indexing, and the first recall
search — on a fresh machine, timed headless (`--yes`), as measured by the
`init-e2e` CI job on a fresh GitHub-hosted ubuntu runner. **Excluded:** OS
setup, installing the `claude` CLI itself (CI runs without it, matching the
graceful-skip path), and human time answering prompts — interactive time isn't
on the clock; `--yes` is what CI proves. **Slow-network note:** the semantic
embedding model downloads on first search (~8s) inside the recall step;
`BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=false` skips that download (full-text
search still works) — a documented escape hatch, never the default.

The wizard exits non-zero when its measured total exceeds 60 seconds, and the
CI job inherits that: a slow run fails loudly with the number printed, rather
than the claim silently drifting.

## Demo mode

Docs pages, screenshots, and tests deserve a store that looks like months of
real use — not hand-mocked content that decays and drifts. The brainbag
launcher seeds one:

```bash
./bin/brainbag demo               # seeds into ~/basic-memory-demo
./bin/brainbag demo --dest DIR    # explicit destination
./bin/brainbag demo --force       # replace a non-empty destination
```

`brainbag version` prints the semver, `brainbag help` the full usage. Exit
codes are tool-like: 0 seeded, 1 usage error, 2 refused (non-empty
destination without `--force`).

What you get: 18 plain-Markdown notes for a plausible solo founder — 3
projects (a software launch, a side iOS app, a house renovation), 4 people,
6 decisions, 3 weekly digests, plus `about-me` and an index note linking
every other note. Notes follow the [AGENTS.md](AGENTS.md) conventions:
kebab-case permalinks, `[[wikilinks]]` that all resolve, categorized
observations, `relates_to` relations — a small graph that reads like the
product works.

**Determinism guarantee:** seeding copies static templates from
`demo/corpus/` verbatim — fixed dates, no clock reads, no randomness — so
two runs on two machines are byte-identical. `tests/test-demo.sh` enforces
that in CI, along with the corpus invariants (six required frontmatter
fields, unique permalinks, no dangling wikilinks).

**Screenshot workflow:** seed fresh (`brainbag demo --force` resets the
store), point any basic-memory client at the directory, capture, reseed —
you get the exact same store back every time.

The real `~/basic-memory` is never touched by default: the destination is
`~/basic-memory-demo`, and only an explicit `--dest` redirects it (a
non-empty target still demands `--force`). The installer installs the
launcher and its corpus, so `brainbag demo` works right after `./install.sh`.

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
| Raycast | `extensions/raycast/` — run from source (`npm ci && npm run dev`) or take `brainbag.rayext` from [Releases](#releases) | `Capture Note` hotkey: type the thought, ⌘↩ files it via `bm tool write-note` | `Search Notes` hotkey: live `bm tool search-notes` list, ↩ opens the note | From source, yes; Store pending a license call |
| Alfred | `extensions/alfred/` — download `brainbag.alfredworkflow` from [Releases](#releases) and import (running workflows needs the [Powerpack](https://www.alfredapp.com/powerpack/)) | `bb` keyword: the query is the note text; ↩ writes it and confirms with the permalink | `bbs` keyword: live search list; ↩ opens the note | Yes |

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

- `brainbag init --import-dir ~/old-notes` — copies a folder of Markdown into
  the store and reindexes.
- `bm import claude` — imports conversations from a Claude JSON export
  (`brainbag init --import-claude <file>` runs it during onboarding).
- `bm import chatgpt` — imports conversations from a ChatGPT JSON export
  (`brainbag init --import-chatgpt <file>`).

Otherwise, seed the store as you go: new decisions and learnings go into
notes, and old context gets re-captured when it next matters.

## Syncing the store across machines

The store is a folder of Markdown: put `~/basic-memory` under git (or
Syncthing, or any file sync) and push it like a notes repo. No server holds
state; each machine's clients read the same files. The optional paid
[basic-memory cloud](https://basicmemory.com) adds hosted sync and mobile
access, but nothing in this kit requires it.

## Team spaces

Shared team knowledge lives in a **team space**: a separate git repo, seeded
from the kit's `space/` scaffold, registered alongside your personal store as
its own basic-memory project. Notes are the same plain Markdown, but changes
to the shared branch land only as reviewed pull requests — and write access
is scoped per topic by GitHub branch protection plus CODEOWNERS. Nothing is
encrypted, and reads are not gated: what the space adds is governance for the
shared branch, not secrecy. The full, honest inventory of what this protects
and what it cannot is in [TRUST-MODEL.md](TRUST-MODEL.md).

**Owner — one-time:**

1. Seed a new GitHub repo from the `space/` folder (its contents become the
   repo root) and edit `space/.github/CODEOWNERS` to name real topic owners.
2. Run `space/setup-protection.sh --dry-run`, review the exact changes, then
   run it for real — it protects `main` (code-owner reviews required, no
   quiet admin bypass) and sends collaborator invites. Needs `gh` and admin
   rights.
3. Teammates accept their invites; the ACL is live from the first merge.

**Teammate — minutes:**

```bash
scripts/join-space.sh <space-name> <owner/repo>
```

Idempotent, like the installer: it verifies git/gh/bm/jq, clones the space to
`~/spaces/<name>` (outside your personal store — a folder inside
`~/basic-memory` is not a separate project), registers it with
`bm project add`, and prints per-client wiring. Your personal store stays the
default project; address the space with the MCP tools' `project` parameter or
search everywhere with `all_projects`.

**Write path:** change a note in the space clone → commit → push a branch →
open a PR → the topic owner approves → merge. Never push directly to main —
protection blocks it, and the etiquette in `AGENTS.md` forbids it for agents.

## Limitations

- **No vendor-memory migration.** Built-in Claude/ChatGPT memories can't be
  exported wholesale; only the JSON-conversation imports above exist. You seed
  the store as you go.
- **Python 3.12+ via uv.** The local install needs uv; `--prerelease=allow`
  must appear on **every** `uv`/`uvx` command that touches basic-memory, or
  dependency resolution silently ages out.
- **Windows untested.** The installer targets macOS/Linux. uv itself supports
  Windows, but paths in `configs/` are shown in macOS/Linux form — flag it if
  you need Windows wiring. (The `brainbag` wizard is likewise bash.)
- **First-use model downloads.** Semantic search and reranking download their
  models on first use; disable both for a strictly offline start. On a slow
  network the first `brainbag init` recall demo eats the ~8s embedding-model
  download — see the escape hatch under *What the 60 seconds measures*.
- **Silent no-op clients.** A tool with neither MCP nor the ChatGPT connector
  simply has no memory — nothing errors; check the table above.

## Hosted service (`server/`)

The brainbag hosted knowledge layer — a multi-user web app and MCP endpoint where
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

Storage is a SQLite file (default `./data/brainbag.db`, override with
`DATABASE_URL` — see `server/.env.example`). The database schema and first
migrations land with the schema PR.

## Releases

Cutting any `v*` tag (e.g. `v0.1.0-rc1`) runs `.github/workflows/release.yml`:
both launcher bundles are linted, built, and attached to a GitHub Release with
generated notes.

- **Alfred** — download `brainbag.alfredworkflow` from the release and import it
  (double-click). Running workflows needs the
  [Powerpack](https://www.alfredapp.com/powerpack/); Alfred 5.5+ recommended.
- **Raycast** — Raycast has no first-party sideload channel, so the release
  attaches `brainbag.rayext` as a verified source bundle. Install from source:
  `npm ci && npm run dev` inside `extensions/raycast/`. Publishing to the
  Raycast Store (the one-click channel) is a manual PR into `raycast/extensions`,
  pending the repo-license decision.

Both extensions shell out to the `bm` binary the installer ships — no server to
manage, and the 0.23.x JSON contract the CI unit tests pin.

### When `bm` reports a wedged main project

A fresh basic-memory install can leave the `main` project wedged — `bm tool`
commands fail even though the store folder exists (upstream basic-memory
#1334/#1003). Both launchers surface `bm`'s own error text and keep the capture:
Raycast keeps the form open, Alfred copies the text to the clipboard. Recovery,
per the [basic-memory troubleshooting guide](https://docs.basicmemory.com/reference/troubleshooting):

```bash
bm --version          # confirm the CLI resolves
bm status             # inspect index health for the project
bm reindex -p main    # reindex the main project
bm reset --reindex    # last resort when the index is stuck — never delete WAL files by hand
```

If the CLI was just installed, restart the terminal and any MCP clients first —
PATH and config changes don't apply until restart.

## Verification

CI checks three things on every change to the kit:

- **Shell hygiene** — `shellcheck` and `bash -n` over `install.sh`, the
  `brainbag` wizard, and every script under `scripts/` and `space/`. The
  launcher extensions get their own jobs: Raycast (ESLint + Prettier,
  typecheck, vitest, build) and Alfred (bundle build with plistlib
  validation + the `node --test` contract suite), plus a hygiene job that
  keeps legacy `pt` naming out of manifests and workflows.

- **Provenance** — `scripts/verify_snippets.py` diffs the `configs/` snippets
  and README claims against the official basic-memory README (fetched
  2026-09-24); an MCP handshake spot-check (`basic-memory mcp` answers an
  `initialize` request) was run against the same release, 0.23.2.
- **The headline claim** — the `init-e2e` job installs the kit on a fresh,
  uncached ubuntu runner, runs `brainbag init --yes` twice, asserts the
  seeded notes are findable via `tool search-notes` both times, and asserts
  the timing summary and headline line print. The second run proves
  idempotence: still exactly three seeded notes, and the seeded project line
  preserved — re-runs rewrite only notes you explicitly re-answer. The
  60-second budget is enforced by the wizard's own exit code.

The real acceptance test is yours: run `./install.sh && brainbag init`, answer
the questions, and watch the recall demo answer *"what is \<you> working on?"*
with your own words.
