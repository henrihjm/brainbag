import * as vscode from 'vscode';

export const STORE_VIEW_ID = 'brainbag.store';

const SCAFFOLD_HINT =
  'Store browser is being wired up — the disk-reading tree lands in a follow-up PR.';

/**
 * Placeholder provider so the contributed `brainbag.store` view renders a
 * calm state instead of an empty grid while the disk-reading tree is under
 * construction in a follow-up PR.
 */
class ScaffoldStoreTree implements vscode.TreeDataProvider<vscode.TreeItem> {
  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(): vscode.ProviderResult<vscode.TreeItem[]> {
    return [
      new vscode.TreeItem(SCAFFOLD_HINT, vscode.TreeItemCollapsibleState.None),
    ];
  }
}

/** Registration seam for the store tree; the follow-up PR swaps the provider. */
export function registerStoreTree(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider(STORE_VIEW_ID, new ScaffoldStoreTree()),
  );
}
