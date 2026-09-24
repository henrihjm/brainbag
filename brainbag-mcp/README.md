# brainbag-mcp

brainbag's own MCP server — a local stdio server that adds the workflow tools
Basic Memory lacks (`remember`, `recall`, `forget`, `link`, `timeline`,
`brief`). It runs **alongside** upstream `basic-memory`, never instead of it.

Status: **scaffold**. The server starts, handshakes, and reports an empty tool
registry; the six tools land in follow-up tasks.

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
