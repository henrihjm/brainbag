# brainbag web app (`apps/web`)

The Next.js 15 (App Router) web app for brainbag — TypeScript + Tailwind CSS.
It coexists with the Tauri 2 + React desktop app at the repository root;
this directory is the command root for the web app.

Routes: `/` landing with a sign-in CTA, `/login` placeholder, `/app`
protected shell — middleware redirects unauthenticated requests to
`/login?next=…` preserving the destination. The five sign-in methods, the
Better Auth core, and the setup guide land in upcoming slices per the
pinned auth spec.

## Develop

```bash
npm install        # from apps/web/
npm run dev        # http://localhost:3000
npm run build      # production build
npm test           # Vitest unit tests + Playwright e2e (local server, hermetic)
```

CI runs lint, build, and tests on PRs touching `apps/web/**`
(`.github/workflows/app-ci.yml`).
