# brainbag serve

`brainbag serve` is the entire backend of the brainbag mobile PWA: a small
Fastify server that serves the capture/browse/search API over the local
basic-memory vault. It runs on Henri's Mac, binds **loopback only**, and
reaches the phone through `tailscale serve` HTTPS. There is no database and no
cloud — the vault's Markdown files are the database, and basic-memory's watcher
makes new files first-class notes for every MCP client.

## Running

```sh
npm install
npm run build && npm start        # node dist/main.js
# or: npm run dev
```

The server:

1. loads the capture journal,
2. spawns and supervises the basic-memory MCP child
   (`basic-memory mcp --transport streamable-http --host 127.0.0.1`), whose
   first lifespan also clears the fresh-install DB trap,
3. serves the API (and the built PWA bundle when `BRAINBAG_STATIC_DIR` is set)
   on `http://127.0.0.1:<port>`.

### Environment

| Variable                     | Default                                  | Meaning                                  |
| ---------------------------- | ---------------------------------------- | ---------------------------------------- |
| `BRAINBAG_PORT`              | `8788`                                   | HTTP port (loopback bind, always)        |
| `BRAINBAG_VAULT_ROOT`        | `~/basic-memory`                         | Vault directory                          |
| `BRAINBAG_JOURNAL_PATH`      | `~/.brainbag/serve/capture-journal.json` | Capture idempotency ledger               |
| `BRAINBAG_STATIC_DIR`        | unset                                    | Built PWA bundle to serve (SPA fallback) |
| `BRAINBAG_MCP_PORT`          | `8000`                                   | Port for the supervised MCP child        |
| `BRAINBAG_SEARCH_TIMEOUT_MS` | `30000`                                  | Search proxy timeout                     |
| `BRAINBAG_LOG_LEVEL`         | `info`                                   | Fastify log level                        |

## HTTP surface

| Method | Path                | Behavior                                                              |
| ------ | ------------------- | --------------------------------------------------------------------- |
| POST   | `/api/captures`     | Write a capture as a note. Idempotent by client-generated `id`.       |
| GET    | `/api/notes`        | Vault walk, newest first — `[{ path, title, modified }]`.             |
| GET    | `/api/notes/{path}` | One note — `{ path, title, markdown, modified }`. 404 when missing.   |
| GET    | `/api/search?q=`    | Proxy to the child's `search_notes`. 503 `{ error }` when it is down. |
| GET    | `/api/health`       | `{ ok, watcher, vault }` — watcher state of the MCP child.            |

### Capture write path

Captures are atomic plain-`.md` writes into the vault — the watcher never sees
a half-written file:

1. the folder is sanitized (relative, no `..`, realpath-checked against the
   vault so symlink escapes are refused),
2. the title is slugified kebab-case; collisions get `-2`, `-3`, … suffixes,
3. the body is written to a temp file, then `rename(2)`'d into place,
4. only then is the capture id recorded in the journal.

The note carries minimal frontmatter (`title`, `type: note`,
`source: brainbag-pwa`); permalinks and modified timestamps stay
basic-memory's property — the watcher backfills them on first touch.

A retried POST with a known client id replays the original result instead of
writing a second note. The journal is the server's only state outside the
vault; it is itself persisted atomically (temp + rename) and survives
restarts. If the rename succeeded but the journal persist failed, the capture
returns 500 and the client's retry rewrites the note (collision suffix makes
that a new file rather than a corruption).

### Degraded states

- The MCP child down: capture and browse keep working (they are plain
  filesystem operations); `/api/search` answers **503** with a visible error —
  never silently empty results.
- `/api/health` reports the child's watcher state; "captured" means written to
  the vault, searchability follows on the watcher's schedule.

## Trust boundary

The server binds `127.0.0.1` and never anything wider — there is no
configuration to change that. Expose it to the tailnet with:

```sh
tailscale serve --bg 8788
```

The tailnet is the only auth boundary (the same caveat basic-memory itself
carries); never port-forward the port.
