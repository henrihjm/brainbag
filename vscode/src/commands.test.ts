const vscode = vi.hoisted(() => ({
  registerCommand: vi.fn(),
  executeCommand: vi.fn(),
  showInformationMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  showInputBox: vi.fn(),
  openExternal: vi.fn(),
  Uri: { file: (fsPath: string) => ({ fsPath, scheme: 'file' }) },
}));

vi.mock('vscode', () => ({
  commands: { registerCommand: vscode.registerCommand, executeCommand: vscode.executeCommand },
  window: {
    showInformationMessage: vscode.showInformationMessage,
    showWarningMessage: vscode.showWarningMessage,
    showErrorMessage: vscode.showErrorMessage,
    showInputBox: vscode.showInputBox,
  },
  env: { openExternal: vscode.openExternal },
  Uri: vscode.Uri,
}));

vi.mock('./tree', () => ({
  refreshStoreTree: vi.fn(),
  setStoreTreeFilter: vi.fn(),
  getStoreTreeFilter: vi.fn(),
}));

vi.mock('./recallPick', () => ({ runSearchStorePick: vi.fn() }));

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtensionContext } from 'vscode';
import { COMMAND_IDS, registerCommands, wiredUpMessage } from './commands';
import { runSearchStorePick } from './recallPick';
import { getStoreTreeFilter, refreshStoreTree, setStoreTreeFilter } from './tree';

function activate(): void {
  vscode.registerCommand.mockReturnValue({ dispose: () => {} });
  registerCommands({ subscriptions: [] } as unknown as ExtensionContext);
}

/** The handler registered for a given command id (last registration wins). */
function handlerFor(commandId: string): (...args: unknown[]) => unknown {
  const call = vscode.registerCommand.mock.calls.find(
    ([id]) => id === commandId,
  ) as unknown as [string, (...args: unknown[]) => unknown];
  if (!call) throw new Error(`${commandId} was not registered`);
  return call[1];
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('registerCommands', () => {
  it('registers every manifest command id and pushes one disposable each', () => {
    activate();
    const registeredIds = vscode.registerCommand.mock.calls.map(([id]) => id);
    expect(new Set(registeredIds)).toEqual(new Set(Object.values(COMMAND_IDS)));
    expect(registeredIds).toHaveLength(Object.keys(COMMAND_IDS).length);
  });

  it('captureSelection keeps its placeholder handshake for the capture PR', async () => {
    activate();
    await handlerFor('brainbag.captureSelection')();
    expect(vscode.showInformationMessage).toHaveBeenCalledWith(
      wiredUpMessage('brainbag.captureSelection'),
    );
  });

  it('wireWorkspace keeps its placeholder handshake for the wiring PR', async () => {
    activate();
    await handlerFor('brainbag.wireWorkspace')();
    expect(vscode.showInformationMessage).toHaveBeenCalledWith(wiredUpMessage('brainbag.wireWorkspace'));
  });

  it('searchStore runs the recall-engine Quick Pick, not the placeholder', async () => {
    activate();
    await handlerFor('brainbag.searchStore')('any event args are ignored');
    expect(runSearchStorePick).toHaveBeenCalledWith();
    expect(vscode.showInformationMessage).not.toHaveBeenCalledWith(
      wiredUpMessage('brainbag.searchStore'),
    );
  });

  it('refreshStore triggers the tree hook', async () => {
    activate();
    await handlerFor('brainbag.refreshStore')();
    expect(refreshStoreTree).toHaveBeenCalledTimes(1);
  });

  it('filterStore prompts prefilled with the current filter and stores the new value', async () => {
    activate();
    vi.mocked(getStoreTreeFilter).mockReturnValue('old');
    vscode.showInputBox.mockResolvedValue('auth');

    await handlerFor('brainbag.filterStore')();

    expect(vscode.showInputBox).toHaveBeenCalledWith(expect.objectContaining({ value: 'old' }));
    expect(setStoreTreeFilter).toHaveBeenCalledWith('auth');
    expect(vscode.showInformationMessage).not.toHaveBeenCalled();
  });

  it('filterStore clears the filter without prompting when invoked from the tree action', async () => {
    activate();

    await handlerFor('brainbag.filterStore')({ clear: true });

    expect(vscode.showInputBox).not.toHaveBeenCalled();
    expect(setStoreTreeFilter).toHaveBeenCalledWith(undefined);
  });

  it('filterStore treats a cancelled prompt as a no-op', async () => {
    activate();
    vscode.showInputBox.mockResolvedValue(undefined);

    await handlerFor('brainbag.filterStore')();

    expect(setStoreTreeFilter).not.toHaveBeenCalled();
  });

  it('openStoreFolder opens the given folder', async () => {
    activate();
    await handlerFor('brainbag.openStoreFolder')('/store');
    expect(vscode.openExternal).toHaveBeenCalledWith({ fsPath: '/store', scheme: 'file' });
  });

  it('openStoreSettings opens the storePath setting', async () => {
    activate();
    await handlerFor('brainbag.openStoreSettings')();
    expect(vscode.executeCommand).toHaveBeenCalledWith('workbench.action.openSettings', 'brainbag.storePath');
  });
});
