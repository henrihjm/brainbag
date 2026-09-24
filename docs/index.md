# brainbag documentation

**brainbag** is a portable knowledge layer: one local-first Markdown store that every AI tool you use can read and write. The store is [basic-memory](https://github.com/basicmachines-co/basic-memory) — plain Markdown notes in `~/basic-memory`, exposed over [MCP](https://modelcontextprotocol.io). This repository is the setup kit that makes installing and wiring it reproducible on a new machine in minutes, plus the app scaffolds and team-space tooling that grow around it.

## Two layers, one ownership line

Every page in this suite says which layer it owns:

| Layer | What it is | How these docs treat it |
|---|---|---|
| **brainbag kit** (this repo) | Installer, per-client configs, app scaffolds (desktop, web, hosted service), team-space kit, dev tooling | Documented as the **source of truth**. If a page and the code disagree, the code wins and the page is a bug. |
| **basic-memory engine** (upstream) | The store itself: MCP server, Markdown knowledge format, search, CLI | Documented **as consumed** at pinned version **0.23.2**. Upstream docs are canonical; if upstream and a page here disagree, upstream wins. |

Upstream: [basicmachines-co/basic-memory](https://github.com/basicmachines-co/basic-memory) · docs: [docs.basicmemory.com](https://docs.basicmemory.com)

## The suite

| Pillar | Pages | Start here for |
|---|---|---|
| **Reference** | [Installing brainbag](reference/install.md) · [basic-memory CLI](reference/basic-memory-cli.md) · [MCP tools](reference/mcp-tools.md) · [Dev commands](reference/dev-commands.md) | Exact commands, flags, and what runs where |
| **Concepts** | [The store](concepts/the-store.md) · [MCP](concepts/mcp.md) · [Sync](concepts/sync.md) · [Formats](concepts/formats.md) | How the pieces work |
| **Tutorials** | [Personal setup in 5 minutes](tutorials/personal-5-minutes.md) · [Team setup](tutorials/team-setup.md) · [Migration](tutorials/migration.md) | Task-first walkthroughs |

## Executable examples

Fenced blocks tagged ```` ```bash exec ```` in these pages are live examples: CI runs them against a scratch store with basic-memory pinned at 0.23.2 and asserts each block's paired ```` ```expect ```` assertions (exit code, output substrings). Untagged blocks are illustrative. See [Dev commands](reference/dev-commands.md#executable-doc-examples) for the contract — docs fail closed.
