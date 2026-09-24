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
