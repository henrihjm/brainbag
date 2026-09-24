import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => ({
  registerTreeDataProvider: vi.fn(),
  TreeItem: class {
    label: unknown;
    collapsibleState: unknown;
    constructor(label: unknown, collapsibleState?: unknown) {
      this.label = label;
      this.collapsibleState = collapsibleState;
    }
  },
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
}));

vi.mock('vscode', () => ({
  window: { registerTreeDataProvider: vscode.registerTreeDataProvider },
  TreeItem: vscode.TreeItem,
  TreeItemCollapsibleState: vscode.TreeItemCollapsibleState,
}));

import type { ExtensionContext } from 'vscode';
import { STORE_VIEW_ID, registerStoreTree } from './tree';

describe('registerStoreTree', () => {
  beforeEach(() => {
    vscode.registerTreeDataProvider.mockReset();
  });

  it('registers the manifest-declared view id', () => {
    registerStoreTree({ subscriptions: [] } as unknown as ExtensionContext);

    expect(vscode.registerTreeDataProvider).toHaveBeenCalledTimes(1);
    expect(vscode.registerTreeDataProvider.mock.calls[0][0]).toBe('brainbag.store');
    expect(STORE_VIEW_ID).toBe('brainbag.store');
  });

  it('the scaffold provider renders one calm hint item', () => {
    registerStoreTree({ subscriptions: [] } as unknown as ExtensionContext);

    const provider = vscode.registerTreeDataProvider.mock.calls[0][1];
    const children = provider.getChildren() as Array<{ label: unknown }>;

    expect(children).toHaveLength(1);
    expect(String(children[0].label)).toContain('being wired up');
  });

  it('getTreeItem is the identity function', () => {
    registerStoreTree({ subscriptions: [] } as unknown as ExtensionContext);

    const provider = vscode.registerTreeDataProvider.mock.calls[0][1];
    const item = { label: 'x' };
    expect(provider.getTreeItem(item)).toBe(item);
  });
});
