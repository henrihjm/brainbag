# brainbag-mcp

brainbag's own MCP server — a local stdio server that adds the workflow tools
Basic Memory lacks (`remember`, `recall`, `forget`, `link`, `timeline`,
`brief`). It runs **alongside** upstream `basic-memory`, never instead of it.

Status: **store layer + recall landed**. The server starts, handshakes, and
serves the `recall` tool; the remaining five tools land in follow-up tasks on
top of the store layer (`src/grammar.ts`, `src/store.ts`, `src/watcher.ts`).

## Tools

- `recall` — ranked lexical search over the store (tf-idf over tokens, exact
  title-phrase boost, recency tiebreak; deterministic for a given store
  state). Every hit cites the note's absolute path plus a heading-or-line
  locator so the client can read the source next; `with_context` adds a
  one-line snippet. Served from an in-memory index (`src/recallIndex.ts`)
  built at startup and refreshed by the store watcher. `readOnlyHint`. An
  empty store returns explicit capture guidance instead of an empty result.
  Remaining tools (remember, forget, link, timeline, brief) follow.

## Store layer

- `src/grammar.ts` — the upstream Basic Memory Markdown grammar as a
  file-format contract: YAML frontmatter (`title`, `type`, `permalink`,
  `tags`), `- [category] text` observations, `- relates_to [[Target]]`
  relations (bare `- [[Target]]` is the `links_to` relation), plus verbatim
  body lines. `renderNote` and `parseNote` round-trip; unknown frontmatter
  keys and prose survive untouched.
- `src/store.ts` — safe file IO against `BRAINBAG_STORE`: store-relative
  `.md` paths only (no absolute paths, no `..` escapes, no hidden segments),
  atomic writes via hidden temp file + rename, `readNote` (null on missing),
  and a recursive `listNotes` that skips hidden segments and non-notes.
- `src/watcher.ts` — `StoreWatcher` init for index refresh: chokidar (no
  native builds) coalesces file events into one debounced refresh signal;
  `awaitWriteFinish` keeps editor-style partial writes out of the index.
- `fixtures/store/` — the conformance corpus: canonical upstream-grammar
  notes the tests parse and re-render byte-identically.

## Layout — two directories, two contracts

- Notes are written into the shared store at `BRAINBAG_STORE` (default
  `~/basic-memory`) in upstream Basic Memory Markdown grammar, so the single
  graph stays intact and Obsidian-readable.
- brainbag-private state (audit trail, templates) lives at `BRAINBAG_STATE`
  (default `~/brainbag`) and is never read by other tools. State never leaks
  into the store.

Both are resolved at startup; a missing store fails fast with a message that
names the env var and the fix.

## Run

Requires Node 20+. Run from checkout (the v1 distribution — after
`npm install && npm run build` in this directory):

    node brainbag-mcp/dist/index.js

## Development

    npm install
    npm run lint        # eslint
    npm run typecheck   # strict tsc, no emit
    npm run build       # emit dist/
    npm test            # vitest, incl. the stdio handshake conformance test
    npm run conformance # handshake test only

Note: the handshake test spawns the **built** `dist/index.js` — run
`npm run build` before `npm test` when iterating (CI does exactly this).

## Clean-room rule

This package reads and writes Markdown files only. It never imports
`basic_memory` (AGPL-3.0); compatibility is file-format level.
