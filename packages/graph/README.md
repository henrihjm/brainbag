# brainbag graph engine (scaffold)

Derived, rebuildable entity–relation graph beside the
[basic-memory](https://github.com/basicmachines/basic-memory) Markdown store:
deterministic extractors, a disposable SQLite index, and three surfaces — the
`brainbag graph` CLI, an MCP traversal tool, and a `{nodes, edges}` JSON
export for the dashboard. The store is **read-only** to this package; deleting
the index loses nothing.

**Status: data model + SQLite store + MCP traversal tools.** The typed data
model (with a draft-07 JSON Schema) and the SQLite-backed `GraphStore` are in —
`build` does a full deterministic rebuild from the Markdown store (read-only: a
hash guard test pins that nothing in the store ever changes), `related` walks
the graph breadth-first, `get`/`export` serve lookups and the dashboard shape.
The `serve-mcp` stdio MCP server (below) is in. The deterministic extractors,
eval harness, and remaining CLI subcommands land in later PRs of the
knowledge-graph-engine epic.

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

## CLI surface

```bash
brainbag graph build [--store <dir>] [--db <file>]   # full deterministic rebuild   (lands in a later PR)
brainbag graph related-to <thing> [--depth N]        # neighborhood walk          (lands in a later PR)
brainbag graph eval --corpus <dir>                   # precision/recall vs gold labels (lands in a later PR)
brainbag graph export [--format json]                # {nodes, edges} for the dashboard (lands in a later PR)
brainbag graph serve-mcp [--db <file>]               # stdio MCP server — shipped
```

Subcommands without a note are stubs until their subtask lands; `--help` prints usage.

## MCP: `brainbag graph serve-mcp`

A small stdio server on the official
[TypeScript MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk)
exposing the traversal tools. They are named `graph_*` so the brainbag-mcp
epic can mount or absorb them later. Both tools answer with structured JSON
(`structuredContent`, plus a text form for clients that ignore it) matching
`schema/graph.schema.json`:

- **`graph_related`** — walk the neighborhood around an entity. Input:
  `{ to, depth? (1..4, default 1), types?, limit? }`. Output: the
  `neighborhood` shape — the resolved entity (or `null`), each neighbor with
  the edge predicate and `note.md:line` provenance, and store info. An
  unknown name is a structured empty result, not an error.
- **`graph_get`** — look up one entity. Input: `{ name }`. Output:
  `{ entity, mentionCount, relationCount }`; a null entity with zero counts
  when the name is unknown.

The index location follows the package conventions: `--db <file>`, then the
`BRAINBAG_GRAPH_DB` environment variable, then
`~/basic-memory/.graph/index.sqlite`. A missing index is opened empty — build
it first (`brainbag graph build`, landing in a later PR).

Wiring for an MCP client (the `configs/` pattern):

```json
{
  "mcpServers": {
    "brainbag-graph": {
      "command": "brainbag",
      "args": ["graph", "serve-mcp"]
    }
  }
}
```
