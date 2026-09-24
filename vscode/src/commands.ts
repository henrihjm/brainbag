import * as vscode from 'vscode';
import { WIRE_COMMAND_ID, registerWireWorkspace } from './wiring/wireWorkspace';

import { StorePaths } from './store/storePaths';
import { runSearchStore } from './store/searchCommand';
import { getStoreTreeFilter, refreshStoreTree, setStoreTreeFilter } from './tree';

export const COMMAND_IDS = {
  captureSelection: 'brainbag.captureSelection',
  wireWorkspace: WIRE_COMMAND_ID,
  searchStore: 'brainbag.searchStore',
  refreshStore: 'brainbag.refreshStore',
  filterStore: 'brainbag.filterStore',
  openStoreSettings: 'brainbag.openStoreSettings',
  openStoreFolder: 'brainbag.openStoreFolder',
} as const;

/** The calm placeholder body shared by the commands other PRs still own. */
export function wiredUpMessage(commandId: string): string {
  return `Brainbag: \`${commandId}\` is being wired up — the full implementation lands in a follow-up PR.`;
}

/** Sibling-PR seams: capture fills this body in its own PR; wiring is real. */
const SIBLING_PLACEHOLDERS: string[] = [COMMAND_IDS.captureSelection];

/**
 * Registration seam for the store and wiring commands. Search, refresh, and
 * the tree-support commands are implemented here; every handler runs guarded
 * so an unexpected failure surfaces as a calm message, not a broken command.
 * Wiring has its real body (./wiring) and guards its own errors.
 */
export function registerCommands(context: vscode.ExtensionContext): void {
  const register = (commandId: string, handler: (...args: unknown[]) => unknown): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(commandId, (...args: unknown[]) => {
        try {
          const result = handler(...args);
          if (result instanceof Promise) {
            result.catch((err: unknown) =>
              void vscode.window.showErrorMessage(`Brainbag: ${errorMessage(err)}`),
            );
          }
        } catch (err) {
          void vscode.window.showErrorMessage(`Brainbag: ${errorMessage(err)}`);
        }
      }),
    );
  };

  for (const commandId of SIBLING_PLACEHOLDERS) {
    register(commandId, () => vscode.window.showInformationMessage(wiredUpMessage(commandId)));
  }
  register(COMMAND_IDS.searchStore, () => runSearchStore());
  register(COMMAND_IDS.refreshStore, () => refreshStoreTree());
  register(COMMAND_IDS.filterStore, (arg?: unknown) => filterStoreCommand(arg));
  register(COMMAND_IDS.openStoreSettings, (arg?: unknown) => openStoreSettings(arg));
  register(COMMAND_IDS.openStoreFolder, (arg?: unknown) => openStoreFolder(arg));
  registerWireWorkspace(context);
}

/**
 * The tree filter: prompts for a file-name substring; an empty value clears
 * it. Dismissing the box (Esc) keeps the current filter. A `{clear: true}`
 * argument (the tree's "Clear Filter" action) clears without prompting.
 */
async function filterStoreCommand(arg?: unknown): Promise<void> {
  if (isClearArg(arg)) {
    setStoreTreeFilter(undefined);
    return;
  }
  const value = await vscode.window.showInputBox({
    title: 'Filter the Knowledge Store tree',
    value: getStoreTreeFilter() ?? '',
    prompt: 'Match note file names (case-insensitive). Leave empty to clear the filter.',
  });
  if (value === undefined) return; // dismissed — keep the current filter
  setStoreTreeFilter(value.trim() || undefined);
}

function isClearArg(arg: unknown): boolean {
  return typeof arg === 'object' && arg !== null && (arg as { clear?: unknown }).clear === true;
}

async function openStoreSettings(arg?: unknown): Promise<void> {
  const target = typeof arg === 'string' && arg ? arg : 'brainbag.storePath';
  await vscode.commands.executeCommand('workbench.action.openSettings', target);
}

/** Opens the store folder in the OS file manager; the tree action passes the path. */
async function openStoreFolder(arg?: unknown): Promise<void> {
  let folder = typeof arg === 'string' && arg ? arg : undefined;
  if (!folder) {
    const paths = currentStorePaths();
    try {
      folder = paths.resolve();
    } catch (err) {
      void vscode.window.showWarningMessage(`Brainbag: ${errorMessage(err)}`);
      return;
    }
  }
  await vscode.env.openExternal(vscode.Uri.file(folder));
}

function currentStorePaths(): StorePaths {
  return new StorePaths({
    settingValue: vscode.workspace.getConfiguration('brainbag').get<string>('storePath'),
  });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
