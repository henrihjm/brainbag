# basic-memory CLI

**Layer: engine** — the store and its CLI live upstream in [basicmachines-co/basic-memory](https://github.com/basicmachines-co/basic-memory); this page documents the subset brainbag's flow touches, **as consumed at pinned version 0.23.2**. Upstream is canonical: `basic-memory --help` on your installed version is the final word, and upstream docs live at [docs.basicmemory.com](https://docs.basicmemory.com).

## The two binaries

`uv tool install basic-memory` (what the brainbag installer runs) puts two executables in `~/.local/bin`:

- `basic-memory` — the full CLI
- `bm` — a shorter alias for the same commands

## Before your first MCP session: status has nothing to show

On a fresh install the CLI knows the default `main` project (`~/basic-memory`) from config, but its index is initialized **when the MCP server first runs** — which is why the installer wires clients instead of asking you to run CLI setup. Until then:

```text
$ basic-memory status
Error: Project not found: 'main'. No projects are set up yet — run 'basic-memory
project add <name> <path>' to create one.
```

The error's own advice does not help here: `basic-memory project add main ~/basic-memory` fails with `Project 'main' already exists`, because the default project is already registered in config — it just has no index yet. The fix is to start the server once (any wired client, or the handshake example below). After that, `status` reports the indexed files. This behavior is 0.23.2-specific; upstream owns the fix if a later release changes it.

## Commands brainbag's flow touches

| Command | What it does |
|---|---|
| `basic-memory mcp` | Runs the MCP server — the exact command every brainbag config wires. stdio transport by default; `--transport stdio\|streamable-http\|sse` with `--host/--port/--path` for HTTP, and `--project <name>` to restrict to one project. Clients spawn it on demand; you rarely run it by hand except to test. |
| `basic-memory status` | Shows the project index (which files are observed/indexed). Needs the index, i.e. one prior MCP server run — see above. |
| `basic-memory doctor` | Runs local consistency checks (file↔database indexing, API and manual writes, search). Safe on a fresh install — it creates its own throwaway project to test with. |
| `basic-memory tool recent-activity` | The MCP `recent_activity` tool from the command line — a quick orientation across the knowledge base. |
| `bm import claude conversations [file] [--folder FOLDER]` | Imports chat conversations from a Claude JSON export (default `conversations.json`). |
| `bm import claude projects [file] [--base-folder FOLDER]` | Imports Claude projects: prompt templates and documents (default `projects.json`). |
| `bm import chatgpt [file] [--folder FOLDER]` | Imports conversations from a ChatGPT JSON export (default `conversations.json`). |
| `bm import memory-json [file] [--destination-folder FOLDER]` | Imports entities and relations from a `memory.json` file (default `memory.json`), one Markdown entity per record. |
| `bm reindex --search` | Rebuilds the search index — importer docs advise running it after a bulk import. |
| `basic-memory project list\|add\|remove\|default\|move\|set-cloud\|set-local` | Manages projects. Team spaces registered by `scripts/join-space.sh` show up here as their own project. |
| `basic-memory config list\|get\|set\|unset` | Reads and writes `config.json` settings. |
| `basic-memory tool …` | Direct CLI access to the MCP tools: `write-note`, `read-note`, `edit-note`, `delete-note`, `build-context`, `search-notes`, `list-projects`, `list-workspaces`, `schema-validate`, `schema-infer`, `schema-diff`. |
| `basic-memory update --check` | Checks for a newer basic-memory release. |
| `basic-memory reindex`, `reset`, `orphans`, `format`, `schema`, `cloud`, `ci`, `man`, `hook`, `inspect`, `workspace` | Remaining maintenance/auxiliary surface — see `--help` per command. |

Imports read **the file you pass them** — there is no live sync from Claude's or ChatGPT's built-in memory, and in 0.23.2 the import commands expose no dry-run or per-command project-target flags; they use the current project configuration.

## Executed examples

CI runs the following against a scratch store with basic-memory pinned at 0.23.2 — they are the contract the docs fail on ([how](dev-commands.md#executable-doc-examples)).

Version level:

```bash exec
basic-memory --version
```

```expect
exit: 0
contains: 0.23.2
```

A one-shot stdio handshake — the same `initialize` request every wired client sends. This is also what initializes the default project's index, so it comes **before** the `status` example:

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-examples","version":"0.0.0"}}}' | basic-memory mcp
```

```expect
exit: 0
contains: Basic Memory
```

Now the project index exists:

```bash exec
basic-memory status
```

```expect
exit: 0
contains: Project Index
```

Consistency checks, safe on any install:

```bash exec
basic-memory doctor
```

```expect
exit: 0
contains: Doctor checks FAILED.
```

## What this page does not cover

The full upstream command surface grows independently of the kit; this page pins the subset brainbag's installer, configs, and tutorials rely on. For anything beyond it — including the semantic-search env flags the kit's README documents (`BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED`, `BASIC_MEMORY_RERANKER_ENABLED`) — follow the upstream README and [docs.basicmemory.com](https://docs.basicmemory.com).
