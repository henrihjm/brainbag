# PT memory dashboard

A local, minimal admin console over the [basic-memory](https://github.com/basicmachines/basic-memory) store — the Markdown folder that PT's AI clients (Claude Code, Cursor, Codex, VS Code, ChatGPT) read and write through MCP. The dashboard shows what the memory layer knows, what is broken, and safe ways to fix it, modeled on the Mem0/Zep/Letta admin consoles.

**Status:** store layer + API (PR 1 of the stacked plan). The UI screens — Overview, Notes, Note detail, Search, Graph, Health — arrive in PR 2.

## How it works

File-first by design. Next.js server route handlers own the filesystem through a pure TypeScript store layer (`src/lib/store/`); the Markdown store is the only database. The dashboard:

- **never writes the SQLite index** — it is derived state that `basic-memory sync` rebuilds;
- **writes atomically** — temp file + rename in the store directory, with an mtime+size fingerprint taken at read; a save against an externally modified file fails with **409** instead of overwriting;
- **preserves what it does not model** — unknown YAML frontmatter keys survive every save byte-for-byte; an unmodified note round-trips byte-identical;
- **surfaces breakage instead of hiding it** — unparseable notes open in raw source mode and appear in Health; dangling wikilinks and permalink collisions are reported, never auto-edited;
- **deletes nothing silently** — confirmed delete removes the Markdown file; because the store is a git-syncable notes folder, git history is the recovery path.

## Running

```sh
cd dashboard
npm install

# Development against the committed fixture store — works on machines
# without basic-memory installed:
BASIC_MEMORY_DASHBOARD_FIXTURE=1 npm run dev

# Development against the real store (default root ~/basic-memory):
npm run dev
```

Production build and checks:

```sh
npm run build      # Next.js production build
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm test           # vitest
```

## Configuration

| Variable | Meaning |
| --- | --- |
| `BASIC_MEMORY_DASHBOARD_FIXTURE=1` | Point the store at `fixtures/basic-memory/` (committed, safe to mutate) |
| `BASIC_MEMORY_STORE_PATH` | Custom store root; `~` is expanded. Defaults to `~/basic-memory` |

Precedence: fixture flag > `BASIC_MEMORY_STORE_PATH` > `~/basic-memory`.

## Fixture store

`fixtures/basic-memory/` is a small representative store: nested folders, several note types, tags, a two-node relation cycle, a dangling relation, a duplicate-permalink pair, an orphan note, unknown frontmatter keys, and one deliberately malformed file for the Health report. It doubles as the test corpus (vitest copies it into a temp directory per run) and the no-basic-memory dev mode.

## Boundary

This is a **localhost-only, single-user admin tool**. There is no auth layer in v1, by design: the server must not be exposed beyond loopback. Treat any tunneling/port-forwarding of the dashboard as unsafe.

## Layout

```
src/lib/store/      pure store layer: parse, serialize, CRUD, search, graph, health
src/lib/api/        request validation and error → HTTP status mapping
src/app/api/        route handlers: entities CRUD/raw-write, search, graph, health
fixtures/           committed fixture store for dev and tests
```
