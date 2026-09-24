# PT service

The hosted, multi-user knowledge layer for PT: each person gets a private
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
`./data/pt.db`) or `:memory:` — see `.env.example`.

Every table carries `user_id`: data isolation is a column filter enforced by
the identity layer, not a file path. Six tables — `users`, `sessions`,
`api_tokens`, `entities`, `observations`, `relations` — are defined in
`src/db/schema.ts`; migrations are checked in under `drizzle/` and applied
with `npm run db:migrate`. Integration tests bootstrap an isolated in-memory
database from the checked-in migrations via `createTestDb()` in
`src/db/test-db.ts`.

### Auth (web)

Email + password accounts with server-side sessions (spec §2). Modules in
`src/auth/`:

| Module          | Responsibility                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `password.ts`   | argon2id hash/verify; min length 10 (registration-time policy)                                                                                     |
| `email.ts`      | trim + lowercase normalization (the identity key) and a syntax check                                                                               |
| `register.ts`   | `registerUser(db, input)` — error union: `invalid_email`, `weak_password`, `duplicate_email`                                                       |
| `login.ts`      | `loginUser(db, input)` — error union: `invalid_credentials`; timing-equalized                                                                      |
| `sessions.ts`   | `createSession` / `resolveSession` / `deleteSession` — 32-byte secrets, SHA-256-hashed ids at rest, 30-day expiry, expired rows reaped fail-closed |
| `cookies.ts`    | `bb_session` cookie — `HttpOnly`, `Secure`, `SameSite=Lax` (`buildSessionCookie` is the only place that mints one)                                 |
| `protection.ts` | protected-path gate (`/graph`, `/tokens`, `/connect`) → redirect to `/login?next=…`                                                                |

Thin POST handlers at `/api/auth/register|login|logout` wire the flows to
HTTP (register 201 / duplicate 409 / bad credentials 401 / malformed 400);
`src/middleware.ts` redirects unauthenticated requests for protected pages.
Downstream integration points: the identity task's `resolveIdentity` =
`resolveSession` (this module) + the API-token lookup; the web UI PR's pages
land under the protected prefixes and are gated automatically.

### CI

`.github/workflows/service.yml` runs lint, typecheck, and tests on every PR to
`main`.

### Troubleshooting

- **`better-sqlite3` v13 segfaults in some sandboxed environments** (observed in
  the Obvious repo sandbox: `new Database()` exits with code 139, both prebuilt
  and compiled from source). The service pins `^12`, whose prebuilt binary
  works everywhere we tested. If you bump to v13 and hit exit 139, test on a
  real host/CI runner before debugging your code.
