# brainbag web

Next.js (App Router) + TypeScript (strict) + Tailwind app for the brainbag
dashboard.

Lives in `web/` as a self-contained app; the repo root holds the PT desktop
app and setup kit, which this directory does not touch.

## Develop

```
pnpm install
pnpm dev
```

## Checks

```
pnpm lint        # ESLint (eslint-config-next, flat config)
pnpm typecheck   # next typegen + tsc --noEmit (strict)
pnpm test        # Vitest + React Testing Library (jsdom)
pnpm build       # production build
```

## Static export

`pnpm build` emits a fully static bundle into `out/` (`next.config.ts` sets
`output: "export"`) — no Node server is involved. The `brainbag serve` binary
embeds that bundle (`--features embed`) and serves it over localhost; API
routes and server actions are unavailable by design, so every capability goes
through the Rust JSON API.

The browser harness (`pnpm exec playwright test`) drives the compiled binary
against a copy of the committed fixture store: screenshot baselines at 1280px,
axe-core WCAG 2.1 AA on every surface, a keyboard-only pass, and graph
accessibility checks. CI runs it in the `dashboard-e2e` job.
