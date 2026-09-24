# brainbag graph engine (scaffold)

Derived, rebuildable entity–relation graph beside the
[basic-memory](https://github.com/basicmachines/basic-memory) Markdown store:
deterministic extractors, a disposable SQLite index, and three surfaces — the
`brainbag graph` CLI, an MCP traversal tool, and a `{nodes, edges}` JSON
export for the dashboard. The store is **read-only** to this package; deleting
the index loses nothing.

**Status: data model + SQLite store.** The typed data model (with a draft-07
JSON Schema) and the SQLite-backed `GraphStore` are in — `build` does a full
deterministic rebuild from the Markdown store (read-only: a hash guard test
pins that nothing in the store ever changes), `related` walks the graph
breadth-first, `get`/`export` serve lookups and the dashboard shape. The
deterministic extractors, eval harness, and MCP tools land in later PRs of
the knowledge-graph-engine epic.

## Package shape

Self-contained (the `web/` precedent): own pnpm lockfile, strict TypeScript,
vitest, Node 20. Root ESLint and root Vitest exclude this directory; CI runs
via the path-filtered `.github/workflows/graph.yml`.

## Development

```bash
pnpm install        # from packages/graph/
pnpm lint           # eslint (flat config)
pnpm typecheck      # tsc --noEmit (strict)
pnpm test           # vitest
pnpm build          # tsc → dist/ (bin entry: dist/cli.js)
```

## Planned CLI surface

```bash
brainbag graph build [--store <dir>] [--db <file>]   # full deterministic rebuild
brainbag graph related-to <thing> [--depth N]        # neighborhood walk
brainbag graph eval --corpus <dir>                   # precision/recall vs gold labels
brainbag graph export [--format json]                # {nodes, edges} for the dashboard
brainbag graph serve-mcp                             # stdio MCP server
```

Each subcommand is a stub until its subtask lands; `--help` prints usage.
