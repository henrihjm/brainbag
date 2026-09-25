# brainbag graph engine (scaffold)

Derived, rebuildable entity–relation graph beside the
[basic-memory](https://github.com/basicmachines/basic-memory) Markdown store:
deterministic extractors, a disposable SQLite index, and three surfaces — the
`brainbag graph` CLI, an MCP traversal tool, and a `{nodes, edges}` JSON
export for the dashboard. The store is **read-only** to this package; deleting
the index loses nothing.

**Status: data model + SQLite store + extractors + eval harness.** The typed
data model (with a draft-07 JSON Schema) and the SQLite-backed `GraphStore` are in —
`build` does a full deterministic rebuild from the Markdown store (read-only: a
hash guard test pins that nothing in the store ever changes), `related` walks
the graph breadth-first, `get`/`export` serve lookups and the dashboard shape.
The `serve-mcp` stdio MCP server (below) and the five deterministic extractors
are in. The eval harness (`brainbag graph eval`, below) gates extraction
precision at **0.9** over a committed fixture corpus. The remaining CLI
subcommands (`build`/`related-to`/`export`) land in later PRs of the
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
brainbag graph eval --corpus <dir>                   # precision/recall vs gold labels — shipped
brainbag graph export [--format json]                # {nodes, edges} for the dashboard (lands in a later PR)
brainbag graph serve-mcp [--db <file>]               # stdio MCP server — shipped
```

Subcommands without a note are stubs until their subtask lands; `--help` prints usage.

## Eval: `brainbag graph eval`

Extraction precision is the engine's contract with its consumers (the
auto-linker pays for false links), so it is measured, not assumed. The harness
builds the **real pipeline** — extractors → SQLite store — over a corpus of
Markdown, then compares the built graph against hand-derived gold labels as
three set comparisons: `(id, type)` entity tuples, `(note, entity, signal)`
mention tuples, and `(note, subject, predicate, object)` relation tuples. It
prints overall **and per-type** precision/recall plus readable diffs
(missing / extra / wrong-type), and exits nonzero below the gate.

```bash
brainbag graph eval --corpus fixtures/corpus
#   --gold <file>            default: <corpus>/../gold.json (the fixtures layout)
#   --format table|json      table is the human report; json is machine-readable
#   --precision-floor <num>  default 0.9 (the spec's gate)
```

The gate **fails (exit 1) when overall precision < 0.9** — recall is reported,
not gated. Two anti-vacuity guards run alongside it: the gold set must contain
at least 50 entities and 25 relations, so an empty predictor or a trivially
small gold cannot pass; and corpus/gold parity is checked (every `.md` note
labeled, no orphan gold entries), so relabeling drift cannot hide.

`fixtures/corpus/` is a committed synthetic corpus (32 notes) covering every
documented convention and its edge cases — see `fixtures/README.md` for the
labeling rules. The gate also lives in vitest (`src/eval.gate.test.ts`), which
additionally proves the gate **fails** under simulated extractor regressions
(retyped entities, injected junk, an empty predictor).

**Measuring your real store:** the same command accepts any local directory —
it writes nothing and commits nothing:

```bash
brainbag graph eval --corpus ~/basic-memory --gold my-gold.json
```

Hand-label a sample of your own notes first (copy the `gold.json` shape); the
fixture numbers do not transfer to a store they were not derived from.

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
