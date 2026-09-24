import * as vscode from 'vscode';

export const COMMAND_IDS = {
  captureSelection: 'brainbag.captureSelection',
  wireWorkspace: 'brainbag.wireWorkspace',
  searchStore: 'brainbag.searchStore',
  refreshStore: 'brainbag.refreshStore',
} as const;

/** The calm placeholder body shared by every scaffold command. */
export function wiredUpMessage(commandId: string): string {
  return `Brainbag: \`${commandId}\` is being wired up — the full implementation lands in a follow-up PR.`;
}

/**
 * Registration seam for the four store commands. Each registration is the
 * seam a follow-up PR fills: capture, wiring, search, and refresh get their
 * real bodies there, without touching extension.ts.
 */
export function registerCommands(context: vscode.ExtensionContext): void {
  for (const commandId of Object.values(COMMAND_IDS)) {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, () => {
        void vscode.window.showInformationMessage(wiredUpMessage(commandId));
      }),
    );
  }
}
