# Installing brainbag

**Layer: kit** — this page documents this repository's `install.sh`, which is the source of truth for what it does. The engine it installs (basic-memory) is documented as consumed at pinned version 0.23.2; see [basic-memory CLI](basic-memory-cli.md) and [MCP tools](mcp-tools.md).

## Prerequisites

- **macOS or Linux.** Windows is untested (paths in `configs/` are shown in macOS/Linux form).
- **bash**, **curl**, and **git** — the installer is a bash script; it needs curl for the uv installer and git to clone this repo.
- **Nothing else.** The installer brings uv, which brings its own Python (3.12+) for basic-memory. Installs land in `~/.local/bin` — no root required.

## One command

```bash
git clone https://github.com/henrihjm/brainbag.git
cd brainbag
./install.sh
```

The script is **idempotent**: every step checks before acting, so re-running is a no-op. There is deliberately no `curl | bash` one-liner — step 4 points you into `configs/` in the cloned repo, which would not exist in a piped run.

## What the installer does

`install.sh` runs six checks-and-act steps:

1. **uv** — found on PATH, or installed via the official [astral.sh/uv](https://docs.astral.sh/uv/) script; a fresh install re-exports `~/.local/bin` onto PATH for the run.
2. **basic-memory** — `uv tool install basic-memory --prerelease=allow`, skipped when `uv tool list` already shows it. Both `basic-memory` and the `bm` alias land in `~/.local/bin`.
3. **Claude Code wiring** — when the `claude` CLI is present, registers the MCP server:
   `claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp`
   (idempotence check: `claude mcp get basic-memory`). Without the CLI it prints that exact command to paste later.
4. **Remaining clients** — prints copy-paste pointers into `configs/`: Claude Desktop, Cursor, Codex CLI, VS Code, and ChatGPT (cloud path recommended; fully local needs a publicly reachable endpoint).
5. **Seed note** — suggests creating your first note so your tools have something to recall:

   ```bash
   mkdir -p ~/basic-memory
   $EDITOR ~/basic-memory/about-me.md
   ```

6. **Team space (optional)** — pointer only; the installer itself stays personal-scoped. Shared team knowledge lives in a separate git repo ("space") registered as its own basic-memory project: an owner seeds one from [`space/`](https://github.com/henrihjm/brainbag/tree/main/space) and runs its `setup-protection.sh`; teammates run `scripts/join-space.sh <space-name> <owner/repo>`. See `README.md` ("Team spaces") and [`TRUST-MODEL.md`](https://github.com/henrihjm/brainbag/blob/main/TRUST-MODEL.md). The seed-note and team-space steps are manual by design — an installer never opens your editor or touches remote repos.

> **`--prerelease=allow` is load-bearing.** basic-memory 0.23 depends on a FastMCP 4 pre-release, so **every** `uv`/`uvx` command that touches basic-memory needs the flag — including the MCP command in every client config. Without it, dependency resolution fails. The installer centralizes the wiring in one constant:
>
> ```bash
> MCP_SERVER_CMD=(uvx --prerelease=allow basic-memory mcp)
> ```

## What lands where

| Path | What |
|---|---|
| `~/.local/bin/uv`, `~/.local/bin/uvx` | uv and its tool runner |
| `~/.local/bin/basic-memory`, `~/.local/bin/bm` | The engine CLI and its alias |
| Claude Code MCP registration | Via `claude mcp add` (step 3) — the `claude` CLI's own config |
| `~/basic-memory/` | Your store — plain Markdown you create in step 5; not installed by the script, just suggested |
| `configs/`, `AGENTS.md`, `space/` | Already in the cloned repo — you copy them out; each config's header states where it lands on disk |

Nothing is daemonized and no services are registered; each client spawns the MCP server on demand.

## Verified headless run

CI executes the installer end to end (below, via [run_doc_examples.py](dev-commands.md#executable-doc-examples)) and asserts idempotence on the second run:

```bash exec
./install.sh
```

```expect
exit: 0
contains: [2/5] Installing basic-memory
```

A second run must be a no-op:

```bash exec
./install.sh
```

```expect
exit: 0
contains: Already installed
```

## Verifying the install

Open Claude Code and ask *"what do you know about me?"* — after seeding a note, your context should come back at you. For command-level checks, see [basic-memory CLI](basic-memory-cli.md): `basic-memory doctor` runs consistency checks; `basic-memory status` shows the project index once the MCP server has run at least once.
