# brainbag CLI (Python)

Store binding for the [multi-store mental model](../README.md): a **store** is
an upstream [basic-memory](https://github.com/basicmachines-co/basic-memory)
project; the **personal store** is the default project (`main` at
`~/basic-memory`) and is never created, bound, or modified by this CLI.

## Commands

```bash
brainbag use [store]   # bind this repo to a store (created when missing)
brainbag status        # print the scope stack resolved for this repo
```

- `use` records the binding in `.brainbag/store` at the repo root and appends
  `.brainbag/` to the repo's `.gitignore` — bindings are per machine, like the
  store itself. Re-running is idempotent; running with a different name
  re-points the repo.
- A missing store is created via `basic-memory project add <store>
  ~/.brainbag/stores/<store>`; if creation fails, `use` fails loudly and
  writes nothing — it never falls back to a different store. When that add
  moves upstream's default project (verified: the first `project add` on a
  fresh config does exactly that, and `project default main` fails until a
  server start registers `main`), `use` restores the default — via the
  upstream CLI first, then by setting the flipped key back in config.json —
  and says so; if both restores fail it warns with the exact manual fix.
- `use main` (or `use personal`) is a no-op: the personal store is already
  every scope's fallback.
- `status` prints the scope stack any MCP client resolves here: unbound →
  `personal`; bound → `<store> (primary), personal`.

## Develop

```bash
uv sync          # create .venv with dev tools
uv run pytest    # binding-matrix tests
uv run ruff check .
```
