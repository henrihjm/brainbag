import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => ({
  showInputBox: vi.fn(),
  showQuickPick: vi.fn(),
  showInformationMessage: vi.fn(),
  showErrorMessage: vi.fn(),
  showTextDocument: vi.fn(async () => ({})),
  openTextDocument: vi.fn(async () => ({})),
  uriFromFile: vi.fn((p: string) => ({ fsPath: p, scheme: 'file' })),
}));

vi.mock('vscode', () => ({
  window: {
    showInputBox: vscode.showInputBox,
    showQuickPick: vscode.showQuickPick,
    showInformationMessage: vscode.showInformationMessage,
    showErrorMessage: vscode.showErrorMessage,
    showTextDocument: vscode.showTextDocument,
  },
  workspace: { openTextDocument: vscode.openTextDocument },
  Uri: { file: vscode.uriFromFile },
}));

import type { McpClient } from './store/mcpClient';
import { StorePaths } from './store/storePaths';
import { runSearchStorePick } from './recallPick';
import type { RecallDeps } from './recall';

const HIT = {
  permalink: 'auth-rate-limiting',
  title: 'Auth rate limiting',
  excerpt: 'We rate limit login attempts.',
  folder: 'engineering',
  observations: [],
};

function mockedClient(overrides: Partial<McpClient> = {}): McpClient {
  return {
    initialize: vi.fn(async () => ({ serverName: 'basic-memory', version: '0' })),
    searchNotes: vi.fn(async () => []),
    recentActivity: vi.fn(async () => []),
    writeNote: vi.fn(async () => ({ permalink: '', path: '' })),
    editNote: vi.fn(async () => ({ path: '' })),
    dispose: vi.fn(),
    ...overrides,
  };
}

describe('runSearchStorePick', () => {
  let storeDir: string;
  let client: McpClient;

  beforeEach(async () => {
    storeDir = await mkdtemp(path.join(tmpdir(), 'brainbag-pick-'));
    await mkdir(path.join(storeDir, 'engineering'), { recursive: true });
    await writeFile(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'), 'note body');

    client = mockedClient();
    for (const mock of [
      vscode.showInputBox,
      vscode.showQuickPick,
      vscode.showInformationMessage,
      vscode.showErrorMessage,
      vscode.showTextDocument,
      vscode.openTextDocument,
      vscode.uriFromFile,
    ]) {
      mock.mockClear();
    }
    vscode.showInputBox.mockResolvedValue(undefined);
    vscode.showQuickPick.mockResolvedValue(undefined);
  });

  function deps(): RecallDeps {
    return {
      client: () => client,
      storePaths: () => new StorePaths({ settingValue: storeDir }),
    };
  }

  async function invoke(): Promise<void> {
    await runSearchStorePick(deps());
  }

  it('asks for a query, previews hits, and opens the picked note', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([HIT]);
    vscode.showInputBox.mockResolvedValue('rate limiting');
    vscode.showQuickPick.mockImplementation(async (items: Array<{ path: string | null; label: string }>) => items[0]);

    await invoke();

    expect(client.searchNotes).toHaveBeenCalledWith('rate limiting', 5);
    const picks = vscode.showQuickPick.mock.calls[0][0] as Array<{
      label: string;
      description: string;
      detail: string;
      path: string | null;
    }>;
    expect(picks).toHaveLength(1);
    expect(picks[0]).toEqual({
      label: 'Auth rate limiting',
      description: 'engineering',
      detail: 'We rate limit login attempts.',
      path: path.join(storeDir, 'engineering', 'auth-rate-limiting.md'),
    });
    expect(vscode.openTextDocument).toHaveBeenCalledWith(
      expect.objectContaining({ fsPath: path.join(storeDir, 'engineering', 'auth-rate-limiting.md') }),
    );
    expect(vscode.showTextDocument).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the input box is dismissed', async () => {
    await invoke();
    expect(vscode.showQuickPick).not.toHaveBeenCalled();
    expect(client.searchNotes).not.toHaveBeenCalled();
  });

  it('reports an empty result set without opening anything', async () => {
    vscode.showInputBox.mockResolvedValue('quantum widgets');

    await invoke();

    expect(vscode.showInformationMessage).toHaveBeenCalledWith(expect.stringContaining('No notes matched'));
    expect(vscode.showQuickPick).not.toHaveBeenCalled();
  });

  it('surfaces client errors as plain-text calm copy with the install hint', async () => {
    (client.searchNotes as ReturnType<typeof vi.fn>).mockRejectedValue(new (await import('./store/mcpClient')).UvxMissing());
    vscode.showInputBox.mockResolvedValue('q');

    await invoke();

    expect(vscode.showErrorMessage).toHaveBeenCalledTimes(1);
    const message = vscode.showErrorMessage.mock.calls[0][0] as string;
    expect(message).toContain('astral.sh/uv');
    expect(message).not.toContain('**'); // window messages render plain text
    expect(vscode.showQuickPick).not.toHaveBeenCalled();
  });
});
