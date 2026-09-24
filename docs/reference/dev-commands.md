# Dev commands

**Layer: kit** — everything here is this repository's own tooling and CI. The only engine dependency is basic-memory 0.23.2, installed by the scripts that test docs examples; see [basic-memory CLI](basic-memory-cli.md) for that surface.

## Doc integrity scripts

The docs suite has two Python 3 standard-library guards plus shell hygiene, run by CI (table below) and safe to run locally:

| Script | What it checks | Failure mode |
|---|---|---|
| `scripts/run_doc_examples.py` | Every ```` ```bash exec ```` block in `docs/*.md` runs against a scratch store; paired ```` ```expect ```` assertions (exit code + output substrings) must hold | Non-zero exit with a `doc:line` failure report — **docs fail closed** |
| `scripts/verify_snippets.py` | The 6 config snippets in `configs/` and 4 claims in `README.md` appear verbatim in the live upstream basic-memory README / semantic-search doc | Non-zero exit with a per-snippet diff report |
| `shellcheck install.sh` + `bash -n install.sh` | Shell lint and syntax on the installer | CI job goes red |

`verify_snippets.py` is the repo's drift guard for pinned snippets (fetched 2026-09-24); it needs network access (curl) and caches the fetched upstream text under `/tmp`.

## Executable doc examples

A fenced block tagged ```` ```bash exec ```` is a live example; a paired ```` ```expect ```` block asserts its exit code and output substrings. The convention, shown with indented fence lines:

    ```bash exec
    basic-memory status
    ```
    ```expect
    exit: 0
    contains: project
    ```

Runner behavior, from `scripts/run_doc_examples.py`:

- Scans the given files or directories (`python3 scripts/run_doc_examples.py docs/` is the invocation; default is `docs/` at the repo root). Scanning **fails closed** on extraction problems too: unclosed fences, orphan `expect` blocks, unrecognized directives, empty blocks — and a run with zero examples fails.
- Redirects `HOME` into a scratch dir, seeds a fixture store (two Markdown notes, no daemon) at `$DOC_EXAMPLES_STORE`, and disables semantic search and the reranker (`BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=false`, `BASIC_MEMORY_RERANKER_ENABLED=false`) so first use triggers no model downloads.
- Runs examples in document order; filesystem state persists between them (see [basic-memory CLI](basic-memory-cli.md), whose handshake example must precede its `status` example).
- Per-example timeout of 120 s by default (`--timeout`), matched against stdout+stderr combined. `--scratch <dir>` reuses a scratch dir instead of a fresh temp one.
- Prints one `PASS`/`FAIL` line per example with `doc:line` origins; exit 0 only when every example passed.

A block with no `expect` block defaults to asserting exit 0. Untagged fenced blocks are illustrative prose and never executed.

## Component dev loops

| Component | Directory | Commands |
|---|---|---|
| Desktop app (Tauri 2) | repo root | `npm run dev` · `npm run build` · `npm run preview` · `npm run lint` · `npm run test` · `npm run tauri` · `npx tauri build [--no-bundle]` |
| Desktop Rust shell | `src-tauri/` | `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` · `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` · `cargo test --manifest-path src-tauri/Cargo.toml` |
| Hosted service (Next.js + Drizzle) | `server/` | `npm run dev` · `build` · `start` · `lint` · `typecheck` · `test` · `format` · `format:check` · `db:generate` · `db:migrate` — Node 20 (pinned in `server/.nvmrc`) |
| Web app shell (Next.js) | `apps/web/` | `npm run dev` · `build` · `start` · `lint` · `test:unit` (Vitest) · `test:e2e` (Playwright) — Node 22 |
| Go CLI (upgrade/version manager foundation) | `cmd/brainbag/`, `internal/` | `go vet ./...` · `go test ./...` · `go build ./...` · `goreleaser check` · `goreleaser build --snapshot --clean` |
| Team spaces | `space/`, `scripts/` | `scripts/join-space.sh <space-name> <owner/repo>` · `scripts/test-join-space.sh` · `space/setup-protection.sh` — see `TRUST-MODEL.md` |

Naming note: manifests still carry the pre-rename `pt` name (`package.json`, Cargo, `pt-web`); docs standardize on **brainbag**. The transition is tracked in its own branch — pages here do not propagate manifest names.

## CI workflows

All five run on push and PR to `main` (paths-filtered where noted):

| Workflow | Scope | Jobs |
|---|---|---|
| `.github/workflows/ci.yml` | `install.sh` | `shellcheck` + `bash -n` |
| `.github/workflows/app.yml` | Desktop app | UI: ESLint, Vitest, tsc+Vite build · Rust: fmt, clippy (`-D warnings`), tests, `tauri build --no-bundle` · unsigned macOS `.app`/`.dmg` artifact on pushes to `main` |
| `.github/workflows/app-ci.yml` | `apps/web/**` only | Lint, build, unit tests, Playwright e2e (chromium installed in CI), report artifact on failure |
| `.github/workflows/cli.yml` | Go CLI | `go vet`, `go test`, `go build` + `goreleaser check` + snapshot build (keeps the release path from drifting) |
| `.github/workflows/service.yml` | `server/` | Lint + Prettier check · typecheck · Vitest |

The docs checks (both scripts above) are wired the same way when the docs workflow lands — until then, run them locally per the PR checklist.

## Executed smoke examples

Help-level checks — the same two every docs change should be able to pass:

```bash exec
bash -n install.sh
```

```expect
exit: 0
```

```bash exec
python3 scripts/run_doc_examples.py --help
```

```expect
exit: 0
contains: exec examples
```
