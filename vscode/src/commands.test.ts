import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => ({
  registerCommand: vi.fn(),
  showInformationMessage: vi.fn(),
}));

vi.mock('vscode', () => ({
  commands: { registerCommand: vscode.registerCommand },
  window: { showInformationMessage: vscode.showInformationMessage },
}));

import type { ExtensionContext } from 'vscode';
import { COMMAND_IDS, registerCommands, wiredUpMessage } from './commands';

function fakeContext(): { subscriptions: unknown[] } {
  return { subscriptions: [] };
}

describe('wiredUpMessage', () => {
  it('names the command and promises a follow-up', () => {
    const message = wiredUpMessage('brainbag.searchStore');
    expect(message).toContain('brainbag.searchStore');
    expect(message).toContain('being wired up');
  });
});

describe('registerCommands', () => {
  beforeEach(() => {
    vscode.registerCommand.mockReset().mockReturnValue({ dispose() {} });
    vscode.showInformationMessage.mockReset();
  });

  it('registers all four manifest commands', () => {
    registerCommands(fakeContext() as unknown as ExtensionContext);

    const ids = vscode.registerCommand.mock.calls.map((call) => call[0]);
    expect(ids).toEqual(Object.values(COMMAND_IDS));
  });

  it('pushes every registration into context subscriptions', () => {
    const context = fakeContext();
    registerCommands(context as unknown as ExtensionContext);

    expect(context.subscriptions).toHaveLength(4);
  });

  it('invoking a command surfaces the calm wired-up message', () => {
    registerCommands(fakeContext() as unknown as ExtensionContext);

    const handler = vscode.registerCommand.mock.calls.find(
      (call) => call[0] === 'brainbag.captureSelection',
    )?.[1];
    handler();

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(
      wiredUpMessage('brainbag.captureSelection'),
    );
  });
});
