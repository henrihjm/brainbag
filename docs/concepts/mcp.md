# MCP

> **Layer: kit wires, engine serves** — which command each client runs is this kit's (source of
> truth, below); the MCP server those commands start is upstream
> [basic-memory](https://github.com/basicmachines-co/basic-memory), documented as consumed at
> pinned version **0.23.2**. Where upstream and this page disagree, upstream wins.

[MCP](https://modelcontextprotocol.io) — the Model Context Protocol — is how an AI client calls
tools beyond chat: the client spawns a server process and exchanges JSON-RPC with it over
stdio. brainbag uses that to put your [knowledge store](the-store.md) one tool call away from
every client you use, without leaving the chat.

## The one command

Every template in [`configs/`](../../configs/) starts the same server — the kit's central
constant, `MCP_SERVER_CMD` in [`install.sh`](../../install.sh):

```bash
uvx --prerelease=allow basic-memory mcp
```

- **stdio transport.** The client spawns this command itself and speaks JSON-RPC on its
  stdin/stdout. No daemon, no port, nothing running in the background — the store needs no
  server process; each client brings its own up on demand.
- **`--prerelease=allow` is load-bearing.** basic-memory 0.23.2's MCP stack is FastMCP
  **4.0.0b1 — a pre-release** — and the flag is what tells uv it may resolve pre-release
  dependencies. The kit's rule, in the installer and every config template, is that **every**
  `uv`/`uvx` command touching basic-memory carries the flag: a command without it is how an
  install "silently ages out" (see [Limitations](../../README.md#limitations) and the
  installer's note in [Installing brainbag](../reference/install.md#what-the-installer-does)).

The `uvx` form runs the server ephemerally, per client invocation. `install.sh` also does
`uv tool install basic-memory --prerelease=allow`, which puts the same server on your PATH as
`basic-memory mcp` (the package installs the `bm` alias too) — that is the binary the
[CLI reference](../reference/basic-memory-cli.md) documents. Same engine either way.

## What a client's first contact looks like

A client connects by sending one `initialize` request. This is the whole handshake — and the
moment the engine registers its default project and builds the index for a fresh store (see
[The store](the-store.md)):

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-concepts","version":"0"}}}' | basic-memory mcp
```

```expect
exit: 0
contains: serverInfo
contains: Basic Memory
```

## What the client gets

The server exposes the memory tools — search, read, write, and edit notes, navigate the
knowledge graph, manage projects — so capture and recall happen inside the chat instead of in
a separate app. basic-memory 0.23.2 ships **21 tools** across six groups: content, search &
discovery, knowledge graph, projects, schema, and compatibility/diagnostics (the last is the
OpenAI-compatible `search`/`fetch` pair ChatGPT connectors use). The full enumerated list with
arguments is in [MCP tools](../reference/mcp-tools.md); pass `output_format="json"` when a
program, not a person, will read the result.

Wiring a client is one paste per client — the templates in [`configs/`](../../configs/) each
say where they land on disk, and the installer registers Claude Code automatically. For the
session-start briefings, checkpoints, and `/basic-memory:*` commands, Claude Code additionally
takes the upstream plugin; note that upstream's `bm install claude-code` shortcut does not
exist in 0.23.2 (the working path is in [MCP tools](../reference/mcp-tools.md)). The
end-to-end path: [personal setup in 5 minutes](../tutorials/personal-5-minutes.md).
