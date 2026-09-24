# Auth setup — credentials for the five sign-in methods

brainbag sign-in supports five methods: **Google**, **GitHub**, **Apple**,
**Microsoft**, and an **email magic link**. The auth core is Better Auth,
mounted at `/api/auth/[...all]` in `apps/web`, and it is built to run on **any
subset** of configured providers: a provider without credentials is simply
absent from the sign-in surface, but a half-configured pair (an ID without its
secret) is a named error at first auth use — never a mysterious 500.

This guide takes you from nothing to live credentials, one section at a time.
Nothing here requires a code change: every credential lands in an environment
variable. The variable names are the contract checked by `apps/web/lib/env.ts`,
and `apps/web/.env.example` is the copyable template.

> Verify steps describe the finished sign-in surface (five methods, unconfigured
> providers disabled with a "setup required" hint). The environment checks in
> each checklist apply regardless of which checkout you are on.

**The workflow, once per section:** create the credential in the provider's
console, copy it into `apps/web/.env.local`, restart the dev server
(`npm run dev` in `apps/web`), then run that section's checklist.

## At a glance

| Method | Environment variables | Created in |
| --- | --- | --- |
| Core (required) | `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Postgres provider + generated secret |
| Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Cloud Console → OAuth client (Web) |
| GitHub | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub → Developer settings → OAuth Apps |
| Apple | `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`, `APPLE_KEY_ID`, `APPLE_TEAM_ID`, `APPLE_APP_BUNDLE_ID` | Apple Developer → Sign in with Apple key |
| Microsoft | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` | Azure portal → Microsoft Entra ID → App registration |
| Email magic link | `RESEND_API_KEY`, `EMAIL_FROM` | Resend → API key + verified sending domain |

The core trio is required. Everything else is optional and validated
**both-or-neither** — set a pair completely or not at all.

### Callback URLs

Social providers redirect back to one callback route per provider. Wherever
`{BASE}` appears below, substitute your `BETTER_AUTH_URL` —
`http://localhost:3000` in development, your production origin in deployment:

| Method | Redirect URI to register |
| --- | --- |
| Google | `{BASE}/api/auth/callback/google` |
| GitHub | `{BASE}/api/auth/callback/github` |
| Apple | `{BASE}/api/auth/callback/apple` |
| Microsoft | `{BASE}/api/auth/callback/microsoft` |

Magic-link sign-in never detours through a provider site — the emailed link
returns straight to the app.

## 1. Postgres — `DATABASE_URL`

The auth core stores users, sessions, linked accounts, and magic-link tokens
in four Postgres tables — `user`, `session`, `account`, `verification` —
defined in `apps/web/db/schema.ts`. Any Postgres 14+ works: local, or a
managed provider (Neon, Supabase, RDS, …).

1. Create a database. Locally, with the `psql` CLI:
   ```sql
   CREATE DATABASE brainbag;
   ```
2. Collect the connection string in the standard form
   `postgresql://USER:PASSWORD@HOST:5432/brainbag`.
3. Create the four tables. This DDL mirrors `apps/web/db/schema.ts` exactly —
   if that file changes, mirror the change here:
   ```sql
   CREATE TABLE IF NOT EXISTS "user" (
     "id" text PRIMARY KEY,
     "name" text NOT NULL,
     "email" text NOT NULL UNIQUE,
     "email_verified" boolean NOT NULL DEFAULT false,
     "image" text,
     "created_at" timestamp NOT NULL DEFAULT now(),
     "updated_at" timestamp NOT NULL DEFAULT now()
   );

   CREATE TABLE IF NOT EXISTS "session" (
     "id" text PRIMARY KEY,
     "expires_at" timestamp NOT NULL,
     "token" text NOT NULL UNIQUE,
     "created_at" timestamp NOT NULL DEFAULT now(),
     "updated_at" timestamp NOT NULL DEFAULT now(),
     "ip_address" text,
     "user_agent" text,
     "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
   );
   CREATE INDEX IF NOT EXISTS "session_user_id_idx" ON "session" ("user_id");

   CREATE TABLE IF NOT EXISTS "account" (
     "id" text PRIMARY KEY,
     "account_id" text NOT NULL,
     "provider_id" text NOT NULL,
     "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
     "access_token" text,
     "refresh_token" text,
     "id_token" text,
     "access_token_expires_at" timestamp,
     "refresh_token_expires_at" timestamp,
     "scope" text,
     "password" text,
     "created_at" timestamp NOT NULL DEFAULT now(),
     "updated_at" timestamp NOT NULL DEFAULT now()
   );
   CREATE INDEX IF NOT EXISTS "account_user_id_idx" ON "account" ("user_id");

   CREATE TABLE IF NOT EXISTS "verification" (
     "id" text PRIMARY KEY,
     "identifier" text NOT NULL,
     "value" text NOT NULL,
     "expires_at" timestamp NOT NULL,
     "created_at" timestamp NOT NULL DEFAULT now(),
     "updated_at" timestamp NOT NULL DEFAULT now()
   );
   CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");
   ```
4. Put the connection string in `apps/web/.env.local`:
   ```bash
   DATABASE_URL="postgresql://user:password@localhost:5432/brainbag"
   ```

### Verify it works

- [ ] `psql "$DATABASE_URL" -c '\dt'` lists `user`, `session`, `account`,
      `verification`.
- [ ] Removing `DATABASE_URL` and touching any auth route surfaces an error
      naming `DATABASE_URL` ("Invalid auth environment: …"), not a stack trace
      from deep inside a driver. Restore it before continuing.

## 2. Core auth — `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`

Two variables configure Better Auth itself:

- `BETTER_AUTH_SECRET` — the session-signing secret, at least 32 characters.
  Generate one with `openssl rand -base64 32`.
- `BETTER_AUTH_URL` — the canonical app URL, no trailing slash. Locally:
  `http://localhost:3000`.

```bash
BETTER_AUTH_SECRET="<generated secret>"
BETTER_AUTH_URL="http://localhost:3000"
```

### Verify it works

- [ ] The generated secret is 32+ characters — the validator rejects shorter
      secrets and names the variable.
- [ ] `BETTER_AUTH_URL` has no trailing slash and matches the origin you open
      in the browser.
- [ ] With the core set and no providers, the sign-in surface renders with
      every provider disabled ("setup required") and no boot errors in the
      server log.

## 3. Google

Console: [console.cloud.google.com](https://console.cloud.google.com) →
APIs & Services.

1. Create (or select) a project.
2. **OAuth consent screen** — user type *External*; set the app name and a
   support email. Stick to the default scopes (`openid`, `email`, `profile`);
   sensitive scopes trigger review.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. Authorized JavaScript origins: `http://localhost:3000` (add your production
   origin when you deploy).
5. Authorized redirect URIs: `{BASE}/api/auth/callback/google`.
6. Copy the credentials into `apps/web/.env.local`:
   ```bash
   GOOGLE_CLIENT_ID="<client id>.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="<client secret>"
   ```

### Verify it works

- [ ] Restart the dev server — the Google button on the sign-in surface is
      enabled (it was disabled with a "setup required" hint before).
- [ ] Clicking it lands on `accounts.google.com` showing your app's name.
- [ ] Consenting returns you to the app, signed in with your Google email.
- [ ] Cancelling consent returns you to the sign-in surface with a readable
      error banner — not a blank screen.

## 4. GitHub

[github.com/settings/developers](https://github.com/settings/developers) →
Developer settings → OAuth Apps.

1. **New OAuth App** — name it; Homepage URL: `{BASE}`.
2. Authorization callback URL: `{BASE}/api/auth/callback/github`.
3. Register, then **Generate a new client secret**. The secret is shown once —
   copy it immediately.
4. Fill in `apps/web/.env.local`:
   ```bash
   GITHUB_CLIENT_ID="<client id>"
   GITHUB_CLIENT_SECRET="<client secret>"
   ```

### Verify it works

- [ ] Restart the dev server — the GitHub button is enabled.
- [ ] Clicking it lands on `github.com/login/oauth/authorize` under your OAuth
      app's name.
- [ ] Authorizing returns you to the app, signed in with your GitHub identity.
- [ ] Denying authorization returns you to the sign-in surface with a readable
      error banner.

## 5. Apple

[developer.apple.com](https://developer.apple.com) → Certificates, Identifiers
& Profiles. Apple is the longest walkthrough: the "client secret" is not a
copy-paste string — you mint it yourself as a signed JWT, and the three extra
variables in the matrix are the inputs to that mint.

1. **Identifiers → App IDs** — register an App ID with *Sign In with Apple*
   enabled. Note its bundle ID; that is `APPLE_APP_BUNDLE_ID`.
2. **Identifiers → Services IDs** — register a Services ID for web sign-in
   (e.g. `com.yourorg.brainbag.web`); that is `APPLE_CLIENT_ID`. Enable
   *Sign In with Apple* on it, click **Configure**, associate the App ID from
   step 1, and add the return URL `{BASE}/api/auth/callback/apple`.
3. **Keys** — create a key with *Sign In with Apple* checked, **Configure** it
   against the App ID, register, and download the `.p8` file (one download —
   keep it safe). Note the **Key ID**; that is `APPLE_KEY_ID`.
4. Your **Team ID** (Membership details page) is `APPLE_TEAM_ID`.
5. Mint `APPLE_CLIENT_SECRET` — a JWT signed ES256 with the `.p8` key:
   - header: `{"alg": "ES256", "kid": "<APPLE_KEY_ID>"}`
   - claims: `iss` = team id, `iat` = now, `exp` = at most 180 days out (Apple
     caps client secrets at six months), `aud` = `https://appleid.apple.com`,
     `sub` = the Services ID (`APPLE_CLIENT_ID`).
6. Fill in `apps/web/.env.local`:
   ```bash
   APPLE_CLIENT_ID="<services id>"
   APPLE_CLIENT_SECRET="<minted JWT>"
   APPLE_KEY_ID="<key id>"
   APPLE_TEAM_ID="<team id>"
   APPLE_APP_BUNDLE_ID="<bundle id>"
   ```

> `apps/web/lib/env.ts` reads only the `APPLE_CLIENT_ID`/`APPLE_CLIENT_SECRET`
> pair. The key id, team id, and bundle id are recorded because you need them
> to mint — and later re-mint — the secret. Calendar the expiry: sign-in stops
> when the JWT does.

### Verify it works

- [ ] Restart the dev server — the Apple button is enabled.
- [ ] Clicking it lands on `appleid.apple.com` showing your Services ID.
- [ ] Consenting returns you to the app, signed in with your Apple ID email.
- [ ] Stopping at the consent screen returns you to the sign-in surface with a
      readable error banner.
- [ ] Before the JWT expires: re-mint `APPLE_CLIENT_SECRET` and update the
      variable — round-trips fail after expiry.

## 6. Microsoft

[portal.azure.com](https://portal.azure.com) → Microsoft Entra ID → App
registrations.

1. **New registration** — name it; supported account types: *Accounts in any
   organizational directory and personal Microsoft accounts* (the broadest
   option; the auth core passes only the credential pair, so tenant-scoped
   sign-in would be a code change).
2. Redirect URI: platform **Web** → `{BASE}/api/auth/callback/microsoft`.
3. **Overview** — copy **Application (client) ID** → `MICROSOFT_CLIENT_ID`,
   and **Directory (tenant) ID** → `MICROSOFT_TENANT_ID`.
4. **Certificates & secrets → New client secret** — copy the secret's *Value*
   column (the secret ID is not the secret). Secrets expire within 24 months —
   calendar the rotation.
5. Fill in `apps/web/.env.local`:
   ```bash
   MICROSOFT_CLIENT_ID="<application (client) id>"
   MICROSOFT_CLIENT_SECRET="<secret value>"
   MICROSOFT_TENANT_ID="<directory (tenant) id>"
   ```

> `apps/web/lib/env.ts` reads the `MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET`
> pair; the tenant id documents where the app is registered.

### Verify it works

- [ ] Restart the dev server — the Microsoft button is enabled.
- [ ] Clicking it lands on `login.microsoftonline.com` showing your app's name.
- [ ] Consenting returns you to the app, signed in with your Microsoft account.
- [ ] Cancelling returns you to the sign-in surface with a readable error
      banner.
- [ ] Before the client secret expires: create a new one, update the variable,
      then delete the old secret.

## 7. Email magic link — Resend

[resend.com](https://resend.com) — the free tier is enough to start.

1. **API Keys → Create API Key** — that is `RESEND_API_KEY`.
2. **Domains → Add Domain** — add the domain you send from, add the DNS
   records Resend shows, and wait for verification. (Resend's onboarding
   sender address works for testing only.)
3. Choose a sender address on that domain — that is `EMAIL_FROM`, as a bare
   address (the validator expects a plain email, no display name).
4. Fill in `apps/web/.env.local`:
   ```bash
   RESEND_API_KEY="re_..."
   EMAIL_FROM="noreply@yourdomain.com"
   ```

The pair is validated both-or-neither like every other credential: an API key
without a sender address is a named error, not a silently unsent email.

### Verify it works

- [ ] Restart the dev server — the magic-link form is enabled.
- [ ] Submitting an email address swaps to the "check your inbox" confirmation
      state, naming the address.
- [ ] The email arrives, sent from your verified domain.
- [ ] Clicking the link returns to the app, signed in with that address.
- [ ] Reusing a spent link returns you to the sign-in surface with a readable
      error, not a blank screen.

## 8. Verify everything together

- [ ] All five methods configured in `apps/web/.env.local`.
- [ ] `npm run dev` in `apps/web`, open the sign-in surface: five methods,
      all enabled.
- [ ] Sign in and back out with each social provider.
- [ ] Magic link: request, receive, click through — and a spent link fails
      readably.
- [ ] Opening a protected route signed-out redirects to the sign-in surface,
      and the original destination is restored after signing in.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Invalid auth environment: DATABASE_URL …` on first auth use | A required core variable is missing or malformed | Set all three core variables (section 1–2) |
| `GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together` (any provider) | Half a pair | Set both or neither |
| Provider still disabled after adding credentials | Env file not loaded, or server not restarted | File must be `apps/web/.env.local`; restart the dev server |
| `redirect_uri_mismatch` (or equivalent) at a provider | Callback typo, or wrong base URL | Re-register `{BASE}/api/auth/callback/<provider>` with `BASE` = `BETTER_AUTH_URL` |
| Apple sign-in worked, then stopped | Client-secret JWT expired (≤ 180 days) | Re-mint `APPLE_CLIENT_SECRET` (section 5) |
| Magic link never arrives | Sending domain unverified, or `EMAIL_FROM` off-domain | Check Resend → Domains; use a sender at a verified domain |
