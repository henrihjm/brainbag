# Personal setup in 5 minutes

**Layers: kit + engine** — the installer and configs in these steps belong to this repository (source of truth); the store commands they set up belong to [basic-memory](https://github.com/basicmachines-co/basic-memory), documented as consumed at pinned version **0.23.2** — upstream is canonical for engine behavior.

In five minutes you will: install the kit, put a first note in your store, wire Claude Code over MCP, and make one capture that outlives the conversation. Blocks tagged ```` ```bash exec ```` run in CI against a scratch store — [the contract](../reference/dev-commands.md#executable-doc-examples) — and steps marked **manual** are genuinely manual: CI never opens an editor or clicks a client UI.

## Step 1 — Install the kit (executable)

Clone the repo and run the installer:

```bash exec
./install.sh
```

```expect
exit: 0
contains: Setup complete.
```

What you should see (abridged — the full script prints its numbered steps):

```text
==> [1/5] Checking for uv
==> [2/5] Installing basic-memory (uv tool)
==> [3/5] Wiring Claude Code (MCP stdio)
    claude CLI not found — after installing Claude Code, paste:
      claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp
==> [5/5] Seed your first note
Setup complete. Newly installed commands live in ~/.local/bin — make sure it
is on your PATH (re-open your shell if unsure).
```

Step [3/5] does the Claude Code wiring itself when the `claude` CLI is on PATH; without it, the printed command **is** the wiring — the same one every template in [configs/](../../configs/) uses. The script is idempotent: re-running is a no-op.

> **`--prerelease=allow` is load-bearing.** basic-memory 0.23 depends on a FastMCP 4 pre-release, so every `uv`/`uvx` command that touches basic-memory needs the flag — the wiring above and every template in `configs/` carry it.

## Step 2 — Seed your first note (manual; CI seeds it with printf)

The installer suggests the note but never opens your editor:

```bash
mkdir -p ~/basic-memory
$EDITOR ~/basic-memory/about-me.md
```

A few lines is enough: who you are, current projects, preferences. The executable version of the same step — the identical file, no editor — is what CI runs:

```bash exec
mkdir -p ~/basic-memory && printf '%s\n' '---' 'title: About Me' 'type: note' 'permalink: about-me' '---' '' 'Who I am, current projects, preferences. A few lines is enough.' '' '- [context] First note, written during brainbag setup' > ~/basic-memory/about-me.md
```

```expect
exit: 0
```

The store is plain Markdown at `~/basic-memory` — noun-like titles with kebab-case permalinks, `- [category]` observations, `[[wikilinks]]` between notes. The conventions live in [AGENTS.md](../../AGENTS.md); the format's semantics are upstream's ([knowledge format](https://docs.basicmemory.com/concepts/knowledge-format/)).

## Step 3 — Wire Claude Code (manual) and prove the connection (executable)

If the installer's step [3/5] registered the server, you are done. Otherwise — or for any other MCP client (Claude Desktop, Cursor, Codex, VS Code, ChatGPT all have templates in [configs/](../../configs/)):

```bash
claude mcp add basic-memory -- uvx --prerelease=allow basic-memory mcp
```

For the full memory bridge — session-start briefings and the `/basic-memory:*` commands used below — also install the [Claude Code plugin](../../README.md#claude-code-plugin-add-on) (**manual**).

Every wired client launches the same server over stdio. That launch is also what initializes the store's index, so the executable stand-in for "open Claude Code" is the one-shot handshake every client sends on connect:

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-tutorials","version":"0.0.0"}}}' | basic-memory mcp
```

```expect
exit: 0
contains: Basic Memory
```

What you should see: the server answers `initialize` with its name and capabilities. On your machine the equivalent is simply opening Claude Code — it spawns the server, talks to it, and the store's index comes up with it.

## Step 4 — Check the store (executable)

```bash exec
basic-memory status
```

```expect
exit: 0
contains: Project Index
```

What you should see (the count varies with your notes):

```text
╭──────────────────────╮
│ main: Project Index  │
│ └── 1 observed files │
╰──────────────────────╯
```

On a fresh install `status` errors with "No projects are set up yet" until the index exists — the handshake in step 3 is what creates it ([why](../reference/basic-memory-cli.md#before-your-first-mcp-session-status-has-nothing-to-show)).

## Step 5 — First capture (manual) and its executable equivalent

With the plugin installed, capture from any Claude Code session (**manual**):

```text
/basic-memory:remember Chose basic-memory over the official MCP memory server
```

The capture lands as a note in your store. The executable equivalent — the same write the MCP tool performs, from the command line:

```bash exec
bm tool write-note --title 'Current Projects' --folder 'notes' --content 'Current projects and open threads, captured during brainbag setup.

- [context] First capture, made from the command line'
```

```expect
exit: 0
contains: "action": "created"
```

The JSON reply names the `file_path` it wrote and the action taken (`created` here; writing over an existing note reports `updated`). Now the payoff, in Claude Code (**manual**): ask *"what do you know about me?"* — your about-me note, your projects note, and everything else in the store come back through [`search_notes`](../reference/mcp-tools.md).

## Where to next

- Put the store under git so it travels: [Sync](../concepts/sync.md). A second machine replays these steps via [Installing brainbag](../reference/install.md).
- Share knowledge with a team: [Team setup](team-setup.md).
- Already have knowledge elsewhere: [Migration](migration.md).
- The full command surface the kit relies on: [basic-memory CLI](../reference/basic-memory-cli.md).
