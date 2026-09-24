# Changelog

All notable changes to Brainbag for Visual Studio Code are documented here.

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
