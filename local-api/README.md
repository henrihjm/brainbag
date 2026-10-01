# brainbag local-api

A tiny loopback-only HTTP API over the [basic-memory](https://github.com/basicmachines-co/basic-memory)
vault (`~/basic-memory` by default). It is the **only writer** of capture notes
and the **only server** the browser extension talks to. It makes **zero
outbound network connections** — capture cannot leak, by construction.

## Quick start

```sh
pnpm install
pnpm start            # or: pnpm dev (watch mode)
```

First boot prints the generated bearer token once and stores it at
`~/.brainbag/local-api-token` (mode `0600`). Later boots read the file
silently. Paste that token into the extension's settings.

```text
brainbag local-api 0.1.0
vault: /home/you/basic-memory
token file: /home/you/.brainbag/local-api-token (generated now, printed once below)
listening on http://127.0.0.1:7741
token: <base64url>
```

## Configuration

| Flag | Env | Default | Meaning |
| --- | --- | --- | --- |
| `--port` | `BRAINBAG_PORT` | `7741` | Loopback port to listen on |
| `--vault` | `BRAINBAG_VAULT` | `~/basic-memory` | Vault directory (created on demand for `web/`) |
| `--token-file` | `BRAINBAG_TOKEN_FILE` | `~/.brainbag/local-api-token` | Bearer token path |

## Endpoints

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/notes` | Bearer | Create a capture (selection or page). Dedupes; writes atomically. |
| `GET /v1/notes?q=&limit=` | Bearer | Recall: tokenized full-text over titles, permalinks, bodies; recency-weighted. A miss returns `[]`. |
| `GET /v1/notes/:permalink` | Bearer | Full note Markdown for the reader view. |
| `GET /v1/health` | — | Vault path + server version so the panel can name the fix. |

### Capture request

```json
{
  "kind": "selection",
  "sourceUrl": "https://www.inkandswitch.com/local-first/",
  "sourceTitle": "Local-first software",
  "selectionText": "quoted passage (selection captures)",
  "pageText": "main-content text (page captures)",
  "summary": "extractive or Ollama-polished summary",
  "summaryEngine": "extractive",
  "tags": ["research"]
}
```

`201` → `{ "action": "created", "permalink": "web/local-first-software", "filePath": "/home/you/basic-memory/web/local-first-software.md" }` —
or `200` with the same shape and `"action": "existing"` when this exact
`sourceUrl` + selection was captured before (search-before-write dedupe; no
duplicate file is ever created).

### Note format

Notes follow the repo's [`AGENTS.md`](../AGENTS.md) memory conventions:
noun-like title, kebab-case permalink (`web/<slug>`, `-2` on collision),
`type: note`, tags including the source domain, ISO `created`, then a body
with the provenance line, the summary, the quoted selection, and a
`- [source] domain` observation. Writes are atomic (temp file + rename), and
the vault watcher (basic-memory) indexes them for every MCP-wired AI client.

## Security model

- Binds `127.0.0.1` only — a connection to any other local interface fails.
- Bearer token required on every route except `/v1/health`.
- `Host` header must be loopback (DNS-rebinding defense) → `403` otherwise.
- CORS is answered only for `chrome-extension://` / `moz-extension://` origins.
- Request bodies are capped at 10 MiB (`413`), and the server makes no
  outbound connections.

## Development

```sh
pnpm lint         # eslint
pnpm typecheck    # tsc --noEmit (strict)
pnpm test         # vitest — unit suites + integration suite on a temp vault
pnpm build        # tsc → dist/ (ESM, Node 20+)
```

The integration suite boots the real server against a temp vault and checks
the spec's acceptance criteria end to end (frontmatter on disk, dedupe,
recall, 401/403, loopback bind).
