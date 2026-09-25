import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { openNotePath } from '../capture/captureSelection';

const EXTENSION_ID = 'brainbag.brainbag-vscode';

const REQUIRED_COMMANDS = [
  'brainbag.captureSelection',
  'brainbag.wireWorkspace',
  'brainbag.searchStore',
  'brainbag.refreshStore',
] as const;

/**
 * Executed inside the test instance of VS Code by @vscode/test-electron.
 * Activation succeeds only if every registration seam ran without error —
 * including the chat participant creation — so this one call covers
 * "activates, commands registered, participant created".
 */
export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  if (!extension) {
    throw new Error(`extension ${EXTENSION_ID} not found in the test instance`);
  }
  await extension.activate();

  const commands = await vscode.commands.getCommands(true);
  for (const commandId of REQUIRED_COMMANDS) {
    if (!commands.includes(commandId)) {
      throw new Error(`command not registered: ${commandId}`);
    }
  }

  // The scaffold command body must stay calm (no throw) when invoked.
  await vscode.commands.executeCommand('brainbag.refreshStore');

  // Open-note path, exercised for real: a server-relative note path must
  // resolve against brainbag.storePath and open in the live workbench —
  // the same code the capture success toast's "Open note" button runs.
  const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brainbag-open-note-'));
  const noteDir = path.join(storeDir, 'engineering');
  fs.mkdirSync(noteDir);
  const noteFile = path.join(noteDir, 'Open path smoke.md');
  fs.writeFileSync(noteFile, '# Open path smoke\n');
  const config = vscode.workspace.getConfiguration('brainbag');
  await config.update('storePath', storeDir, vscode.ConfigurationTarget.Global);
  try {
    await openNotePath('engineering/Open path smoke.md');
    const opened = vscode.window.activeTextEditor?.document.uri.fsPath;
    if (opened !== noteFile) {
      throw new Error(`Open note opened ${opened ?? 'nothing'}, expected ${noteFile}`);
    }
  } finally {
    await config.update('storePath', undefined, vscode.ConfigurationTarget.Global);
  }
}
