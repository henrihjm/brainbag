# brainbag service

The hosted, multi-user knowledge layer for brainbag: each person gets a private
knowledge graph (entities, relations, observations) exposed over MCP to every
AI tool they use. See the root README and the project spec for the full
architecture.

## Stack

- Next.js 15 (App Router, TypeScript) — one process for the web UI and API routes
- Drizzle ORM + better-sqlite3 — SQLite storage, per-user scoping
- Vitest — test runner
- ESLint (`next/core-web-vitals`, `next/typescript`) + Prettier

## Dev setup

Requires Node.js 20 (see `.nvmrc`).

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Commands

| Command               | What it does                                |
| --------------------- | ------------------------------------------- |
| `npm run dev`         | Next.js dev server                          |
| `npm run build`       | Production build                            |
| `npm run lint`        | ESLint                                      |
| `npm run typecheck`   | `tsc --noEmit`                              |
| `npm run test`        | Vitest suite                                |
| `npm run format`      | Prettier write                              |
| `npm run db:generate` | Generate Drizzle migrations from the schema |
| `npm run db:migrate`  | Apply pending migrations to `DATABASE_URL`  |

### Database

Drizzle ORM over SQLite (`better-sqlite3`). The schema lives in
`src/db/schema.ts`; drizzle-kit config in `drizzle.config.ts`; generated
migrations land in `drizzle/`. Point `DATABASE_URL` at a file path (default
`./data/brainbag.db`) or `:memory:` — see `.env.example`.

Every table carries `user_id`: data isolation is a column filter enforced by
the identity layer, not a file path. Nine tables — `users`, `sessions`,
`api_tokens`, `entities`, `observations`, `relations`, `devices`,
`one_time_codes`, and `sync_files` — are defined in `src/db/schema.ts`;
migrations are checked in under `drizzle/` and applied with
`npm run db:migrate`. Integration tests bootstrap an isolated in-memory
database from the checked-in migrations via `createTestDb()` in
`src/db/test-db.ts`.

Two environment variables, both shown in `.env.example`:

- `DATABASE_URL` — SQLite location for `db:migrate` and the db client.
- `DATA_DIR` — root for sync file storage: the sync file store
  (`src/sync`) writes per-user, content-addressed Markdown bodies under
  `<DATA_DIR>/users/<user id>/blobs/`. Plain files on plain disk —
  inspectable with `ls`, no opaque blob store.

Optional SMTP relay, also shown in `.env.example`:

- `SMTP_HOST` and `SMTP_FROM` — when both are set, sign-in codes are emailed
  through this relay. `SMTP_PORT` defaults to 587 (465 implies TLS);
  `SMTP_USER`/`SMTP_PASS` are the relay credentials, and are omitted for
  relays that need no auth.
- When `SMTP_HOST` or `SMTP_FROM` is unset, sign-in codes are printed to the
  server log (`[auth] SMTP not configured — sign-in code for …`). This is the
  documented single-operator mode: honest for one person's instance, never
  for a multi-user one.

### CI

`.github/workflows/service.yml` runs lint, typecheck, and tests on every PR to
`main`.

### Troubleshooting

- **`better-sqlite3` v13 segfaults in some sandboxed environments** (observed in
  the Obvious repo sandbox: `new Database()` exits with code 139, both prebuilt
  and compiled from source). The service pins `^12`, whose prebuilt binary
  works everywhere we tested. If you bump to v13 and hit exit 139, test on a
  real host/CI runner before debugging your code.
