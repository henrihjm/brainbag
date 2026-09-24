import * as vscode from 'vscode';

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
}
