# MCP tools

**Layer: engine** — the MCP server and its tools live upstream in [basicmachines-co/basic-memory](https://github.com/basicmachines-co/basic-memory); this page documents the surface as consumed at pinned version **0.23.2**, verified against a live `tools/list` response. Upstream is canonical: a new upstream release can add, change, or remove tools, and upstream documentation wins.

Every brainbag client config starts the same server over stdio:

```bash
uvx --prerelease=allow basic-memory mcp
```

(`--prerelease=allow` is load-bearing — see [Installing brainbag](install.md#what-the-installer-does).)

## All 21 tools, grouped

| Group | Tools |
|---|---|
| **Content** (7) | `write_note`, `read_note`, `edit_note`, `move_note`, `delete_note`, `read_content`, `view_note` |
| **Search & discovery** (3) | `search_notes`, `recent_activity`, `list_directory` |
| **Knowledge graph** (1) | `build_context` — navigates `memory://` URLs to assemble the context around a topic |
| **Projects** (4) | `list_memory_projects`, `list_workspaces`, `create_memory_project`, `delete_project` |
| **Schema** (3) | `schema_infer`, `schema_validate`, `schema_diff` |
| **Compatibility & diagnostics** (3) | `search`, `fetch` — the OpenAI-compatible pair ChatGPT connectors use — plus `basic_memory_diagnostics` |

The count is a contract: a tool that appears here must exist upstream, and an upstream tool must appear here. CI asserts both directions — the [executable example](#executed-example) below lists the live server's tools, and the kit's coverage check diffs these names against a manifest (see [Dev commands](dev-commands.md)).

## `output_format="json"`

Tools default to human-readable text. Pass `output_format="json"` for structured responses — the right choice whenever another program (a script, an agent's post-processing) will read the result.

## Warning: `bm install claude-code` does not exist in 0.23.2

Upstream's README shows `bm install claude-code` for wiring Claude Code. That subcommand **does not exist** in release 0.23.2 (verified September 2026). The working path until a newer release ships it:

```bash
claude plugin marketplace add basicmachines-co/basic-memory
claude plugin install basic-memory@basicmachines-co
```

(The MCP server itself — the part every client needs — is wired by the brainbag installer regardless; the plugin adds session-start briefings, pre-compaction checkpoints, and the `/basic-memory:*` commands on top.)

## Executed example

CI replays the exact stdio session a client performs — `initialize`, the `initialized` notification, then `tools/list` — and asserts tool names from the response (run by [run_doc_examples.py](dev-commands.md#executable-doc-examples) against a scratch store):

```bash exec
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"docs-examples","version":"0.0.0"}}}' '{"jsonrpc":"2.0","method":"notifications/initialized"}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | basic-memory mcp
```

```expect
exit: 0
contains: write_note
contains: search_notes
contains: basic_memory_diagnostics
```

The full response also carries `serverInfo` (`Basic Memory`) and the server's session-start instructions; the assertions above pin representative names from each of the tool groups.
