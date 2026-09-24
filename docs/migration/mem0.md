# mem0

**What moves:** the memory text, timestamps, and categories — hand-mapped to
JSONL and imported through the one generic path upstream offers. The graph,
scores, and expiry semantics do not survive.

## Export from mem0

mem0 has no bulk-export endpoint. Everything leaves through paged API reads
(verified against mem0's API docs, 2026-09-24):

- **Hosted platform:** `POST https://api.mem0.ai/v3/memories/` — requires a
  `filters` object containing at least one entity ID (`user_id`, `agent_id`,
  `app_id`, or `run_id`; top-level entity IDs are rejected with a 400). Page
  with `page`/`page_size` (max 200 per page). Each memory comes back with
  `id`, `memory` (the fact text), `user_id`/`agent_id`/`app_id`/`session_id`,
  `metadata`, `categories`, `structured_attributes`, `expiration_date`,
  `created_at`, `updated_at`. Add `show_expired: true` if you want expired
  memories included. CLI shortcuts: `mem0 list --user-id <id>` and
  `mem0 get <memory-id>`.
- **Self-hosted OSS:** `GET /memories` on the REST server (no `/v1/` prefix;
  filter by `user_id`/`agent_id`/`run_id`), or skip the API and read the
  storage directly — local Qdrant at `/tmp/qdrant` and SQLite history at
  `~/.mem0/history.db` in library mode, Postgres + pgvector in server mode.

**Unverified:** hosted-API rate limits — page conservatively and back off on
429s. mem0's ToS-level terms on bulk export were not reviewed; if you run a
large hosted account, check them before scripting a full pull. OpenMemory's
storage/export story is also unverified and out of scope here.

## Import path today

No mem0 importer exists upstream. The bridge is `bm import memory-json`,
which reads **JSONL** — one entity or relation record per line:

```json
{"type": "entity", "name": "Henri", "entityType": "person", "observations": ["[preference] Prefers terse commit messages", "[decision] basic-memory over the official MCP memory server"]}
{"type": "relation", "from": "Henri", "to": "brainbag", "relationType": "owns"}
```

Those are the field variants the 0.23.2 importer accepts: `name`/`entityName`
/`id`, `from`/`from_id`, `to`/`to_id`, `relationType`/`relation_type`.

Manual conversion:

1. Page through `POST /v3/memories/` (or `GET /memories`) and collect every
   memory you want to keep.
2. Map to entities: each `user_id`/`agent_id` makes a sensible entity
   subject; each memory's `memory` text becomes an observation, prefixed
   with a `[category]` drawn from mem0's `categories` where one fits —
   preferring update-over-duplicate when a note already exists (see
   AGENTS.md).
3. Write the JSONL file — one line per entity. Importer dates don't exist:
   `created_at`/`updated_at` ride only inside observation strings if they
   matter. Link entities with relation lines (`relates_to`-style
   `[[wikilinks]]` come later) instead of duplicating subjects.
4. Import:

```bash
bm import memory-json [memories.jsonl] [--destination-folder FOLDER]
```

Default input path is `memory.json` (name your file whatever you like and
pass it); each entity becomes a note at
`<destination-folder>/<entityType>/<name>.md`. Relations pointing at
entities you never defined are still written — the importer does not
validate references — so define entities before the relations that use them.

5. Index:

```bash
bm reindex --search
```

The usual upstream constraints apply: no dry-run, no `--project` flag —
staging means the `bm project add` / `bm project default` dance.

## What does not migrate

- **The entity graph** — mem0's connections are inferred from co-occurrence,
  never declared, and there is no graph payload to export (`relations` is
  deprecated to empty). Reason: the data does not exist in any export.
  Rebuild the connective tissue after import as `[[wikilinks]]` and
  `relates_to` relations, inferred from the text.
- **Search scores** — computed per query, never stored. Reason:
  unrecoverable by definition; the store's own semantic search replaces
  them.
- **Entity scoping** — `user_id`/`agent_id`/`app_id`/`run_id` survive the
  API call but die in flat Markdown unless you re-express them as folders or
  frontmatter. Decide before converting.
- **Expiration semantics** — `expiration_date` is data you can carry, but
  auto-hiding does not exist in the store. Reason: no such feature.
- **Memory history and vectors** — not exposed by the hosted API at all;
  self-hosted vectors (Qdrant/pgvector) are embedding internals with no
  Markdown equivalent.

## Tradeoffs

You gain: the facts — human-readable memory text — as notes the store can
search and graph.

You give up: the retrieval machinery. mem0's recall quality *is* its graph
and scores; the store rebuilds recall from wikilinks plus its own embedding
search, and that will not match until the notes are re-linked.

**When not to bother:** if your mem0 memories are few, skip the API entirely
— read them in the dashboard and write the good ones as notes by hand. The
JSONL bridge earns its keep only at volume.

## Automated import (epic 16) — planned

Nothing below is runnable today. The planned brainbag importer must:

- **Input:** mem0 API credentials plus a `filters` object (hosted), or a
  self-hosted endpoint / direct DB dump.
- **Map:** `memory` text → observations with `[category]` prefixes from
  mem0's `categories`; entity scoping → folders or frontmatter;
  `created_at`/`updated_at` → note dates; `expiration_date` → a frontmatter
  field, stated as inert.
- **Report:** per-note manifest and a dry-run — upstream has neither.
- **Still lose:** the graph (rebuild by inference), scores, auto-expiry,
  vectors, memory history.

---
Import behavior verified against basic-memory 0.23.2 · 2026-09-24
Sources: findings-repo §2 (probe-verified import surface), findings-sources
§5 (mem0 export realities) · retrieved 2026-09-24
