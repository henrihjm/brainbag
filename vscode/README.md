# Brainbag for Visual Studio Code

Browse, recall, and capture your [basic-memory](https://github.com/basicmachines-co/basic-memory)
knowledge store without leaving the editor.

Brainbag wraps the Basic Memory store — plain Markdown notes in `~/basic-memory`
exposed over MCP — in four editor surfaces:

- **Store browser** — a sidebar tree over the store: recent notes, folder →
  note hierarchy, ranked search.
- **`@brainbag` recall** — a Copilot Chat participant that answers with a
  digest of your own notes, each hit linked back to its file.
- **Capture Selection as Note** — turn the current editor selection into a
  note (with a source block and deep link) through the server's `write_note`.
- **Wire Workspace to Store** — one click merges the Basic Memory MCP server
  block into the workspace's `.vscode/mcp.json`, idempotently and JSONC-safe.

> **Status — scaffold.** The manifest contributes all four surfaces and every
> registration seam exists; the implementations land in follow-up PRs. Until
> then, commands and `@brainbag` reply with a calm "being wired up" message.

## Requirements

- [uv](https://docs.astral.sh/uv/) — the extension speaks to the store by
  spawning `uvx --prerelease=allow basic-memory mcp` (the `--prerelease=allow`
  flag is mandatory for basic-memory).
- A Basic Memory store on disk (default `~/basic-memory`; override with the
  `brainbag.storePath` setting — absolute paths only, never repo-relative).

## Commands

| Command | Title |
| --- | --- |
| `brainbag.captureSelection` | Brainbag: Capture Selection as Note |
| `brainbag.wireWorkspace` | Brainbag: Wire Workspace to Store |
| `brainbag.searchStore` | Brainbag: Search Notes |
| `brainbag.refreshStore` | Brainbag: Refresh Store |

## Marketplace

The `publisher` field is a placeholder; it is confirmed on the Marketplace
publisher account before the first publish. Distribution ships from CI only —
a `vscode-v*` tag builds the `.vsix`, archives it on GitHub Releases, and
publishes to the Marketplace. No secret-bearing publish runs on a laptop.

## Development

```bash
npm install
npm run compile      # tsc → out/
npm run lint         # eslint
npm run typecheck    # tsc --noEmit
npm test             # vitest — unit tests + activation smoke (xvfb-run -a on Linux)
npm run package      # vsce package → brainbag-vscode-<version>.vsix
```

This package is private (no license field) — the repo is not published as an
open-source project.
