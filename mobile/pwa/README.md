# brainbag-pwa

The installable mobile PWA (spec: "brainbag Mobile PWA — spec", art_grmEfFko).
Capture-first client for the vault: type a thought on the phone, it lands in
`~/basic-memory` via `brainbag serve` (built separately in `mobile/serve`) and
is indexed by basic-memory's watcher for every MCP client.

**Status — UI shell on mock adapters.** The three screens (Capture, Browse,
Reader), the queue badge, and the degraded-search banner run against
in-memory mocks, mirroring the root app's `VaultClient` convention
(`src/vault/`): one seam interface, typed rejections, injectable via props.
The wiring PR replaces the mock defaults with the HTTP client against
`brainbag serve` and an IndexedDB offline queue, and adds the manifest +
service worker.

## Language rule

The UI says a capture was **"captured to your vault"** — never "synced", never
"searchable". Searchability follows the watcher's schedule, not ours.

## Develop

```sh
pnpm install
pnpm dev        # vite dev server
pnpm test       # vitest, jsdom + testing-library
pnpm typecheck  # tsc --noEmit
pnpm build      # typecheck + production bundle
```
