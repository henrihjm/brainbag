# Changelog

All notable changes to Brainbag for Visual Studio Code are documented here.

## Unreleased

- **Capture Selection as Note** (`brainbag.captureSelection`): editor context
  menu on `editorHasSelection`, palette entry, and a `Ctrl/Cmd+Alt+B`
  (`Cmd+Alt+B` on mac) default keybinding. Quick Pick flow with a title
  prefilled from the nearest Markdown heading or enclosing symbol, optional
  category (store folder), and optional `relates_to` permalink. Bodies carry
  the fenced selection, a source block with a `vscode://` deep link, and one
  `- [reference]` observation; writes go through the server's `write_note`.
  Re-capturing the same source lines confirms and appends via `edit_note`.

## 0.1.0 — scaffold

- Manifest contributes all four surfaces: store tree view (`brainbag.store`),
  recall chat participant (`brainbag.recall`), commands
  `brainbag.captureSelection` / `brainbag.wireWorkspace` / `brainbag.searchStore` /
  `brainbag.refreshStore`, editor context menu entry on `editorHasSelection`,
  and the `brainbag.storePath` setting.
- Registration seams (`registerStoreTree`, `registerCommands`,
  `registerParticipant`) with calm placeholder bodies; implementations land in
  follow-up PRs.
- Vitest unit suite plus a `@vscode/test-electron` activation smoke test.
- `vscode.yml` CI gate: eslint, `tsc --noEmit`, vitest, `vsce ls`,
  `vsce package`.
