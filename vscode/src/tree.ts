import * as vscode from 'vscode';

import { StorePaths } from './store/storePaths';
import { buildStoreTree, formatRelativeAge, loadStoreModel, messageNodes, type StoreLoad, type StoreNode } from './store/treeModel';

export const STORE_VIEW_ID = 'brainbag.store';
export const STORE_VIEW_TITLE = 'Knowledge Store';

/** Watcher events are chatty while editors save; one refresh per quiescent burst. */
const WATCHER_DEBOUNCE_MS = 300;

/**
 * The sidebar store browser: reads the store straight from disk through
 * StorePaths (no server round-trip for the tree), renders a Recent section on
 * top of the folder → note hierarchy, narrows by filename under a filter, and
 * renders empty / missing / unreadable stores as calm message + action rows.
 * All tree shape lives in the pure treeModel — this file is the view layer.
 */
class StoreTreeProvider implements vscode.TreeDataProvider<StoreNode>, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<StoreNode | undefined | void>();
  readonly onDidChangeTreeData = this.emitter.event;

  private filter: string | undefined;
  private model: StoreLoad | undefined;
  private loadPromise: Promise<void>;
  private watcher: vscode.FileSystemWatcher | undefined;
  private watcherRoot: string | undefined;
  private watcherTimer: NodeJS.Timeout | undefined;

  constructor() {
    this.loadPromise = this.load();
  }

  dispose(): void {
    if (this.watcherTimer) clearTimeout(this.watcherTimer);
    this.watcher?.dispose();
    this.watcher = undefined;
    this.emitter.dispose();
  }

  /** Re-reads the store from disk (and the current setting), then repaints. */
  refresh(): void {
    this.loadPromise = this.load();
    this.emitter.fire();
  }

  setFilter(filter?: string): void {
    this.filter = filter?.trim() || undefined;
    this.refresh();
  }

  getFilter(): string | undefined {
    return this.filter;
  }

  getTreeItem(element: StoreNode): vscode.TreeItem {
    return toItem(element);
  }

  async getChildren(element?: StoreNode): Promise<StoreNode[]> {
    await this.loadPromise;
    if (!element) {
      if (!this.model) return [];
      if (this.model.state === 'degraded') return messageNodes(this.model.message);
      return buildStoreTree(this.model.notes, { filter: this.filter });
    }
    return element.kind === 'section' || element.kind === 'folder' ? element.children : [];
  }

  private async load(): Promise<void> {
    const paths = currentStorePaths();
    this.model = await loadStoreModel(paths);
    this.syncWatcher(this.model.state === 'ready' ? this.model.resolvedPath : undefined);
  }

  private syncWatcher(resolvedPath: string | undefined): void {
    if (resolvedPath && resolvedPath === this.watcherRoot && this.watcher) return;
    this.watcher?.dispose();
    this.watcher = undefined;
    this.watcherRoot = resolvedPath;
    if (!resolvedPath) return;
    // The store lives outside the workspace (AGENTS.md), so the watcher is
    // rooted at an absolute pattern, not the workspace folder.
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(vscode.Uri.file(resolvedPath), '**/*'),
    );
    const schedule = () => this.scheduleRefresh();
    watcher.onDidChange(schedule);
    watcher.onDidCreate(schedule);
    watcher.onDidDelete(schedule);
    this.watcher = watcher;
  }

  private scheduleRefresh(): void {
    if (this.watcherTimer) clearTimeout(this.watcherTimer);
    this.watcherTimer = setTimeout(() => {
      this.watcherTimer = undefined;
      this.refresh();
    }, WATCHER_DEBOUNCE_MS);
  }
}

function toItem(node: StoreNode): vscode.TreeItem {
  switch (node.kind) {
    case 'section': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Expanded);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon('history');
      item.tooltip = 'Most recently modified notes';
      return item;
    }
    case 'folder': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.Collapsed);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon('folder');
      item.contextValue = 'brainbag-folder';
      return item;
    }
    case 'note': {
      const item = new vscode.TreeItem(node.label, vscode.TreeItemCollapsibleState.None);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon('markdown');
      item.contextValue = 'brainbag-note';
      item.description =
        node.section === 'recent'
          ? formatRelativeAge(node.note.mtimeMs, Date.now())
          : node.section === 'filtered'
            ? node.note.storeRelativePath
            : undefined;
      item.tooltip = `${node.note.storeRelativePath} — modified ${formatRelativeAge(node.note.mtimeMs, Date.now())}`;
      item.command = {
        command: 'vscode.open',
        title: 'Open Note',
        arguments: [vscode.Uri.file(node.note.absolutePath)],
      };
      return item;
    }
    case 'message': {
      const item = new vscode.TreeItem(node.message.message, vscode.TreeItemCollapsibleState.None);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon(
        node.message.kind === 'empty' || node.message.kind === 'no-match' ? 'info' : 'warning',
      );
      item.contextValue = `brainbag-${node.message.kind}`;
      return item;
    }
    case 'action': {
      const item = new vscode.TreeItem(node.action.title, vscode.TreeItemCollapsibleState.None);
      item.id = node.id;
      item.iconPath = new vscode.ThemeIcon('arrow-small-right');
      item.contextValue = 'brainbag-action';
      item.command = {
        command: node.action.command,
        title: node.action.title,
        arguments: node.action.args ?? [],
      };
      return item;
    }
  }
}

function currentStorePaths(): StorePaths {
  return new StorePaths({
    settingValue: vscode.workspace.getConfiguration('brainbag').get<string>('storePath'),
  });
}

// ---------------------------------------------------------------------------
// Registration + module hooks (the scaffold's seam — extension.ts is untouched)
// ---------------------------------------------------------------------------

let refresher: (() => void) | undefined;
let filterSetter: ((filter?: string) => void) | undefined;
let filterGetter: (() => string | undefined) | undefined;

/** Registered by `registerCommands`; repaints the tree from disk. */
export function refreshStoreTree(): void {
  refresher?.();
}

/** Registered by `registerCommands`; sets or clears the filename filter. */
export function setStoreTreeFilter(filter?: string): void {
  filterSetter?.(filter);
}

export function getStoreTreeFilter(): string | undefined {
  return filterGetter?.();
}

/**
 * Registration seam for the store tree: swaps the scaffold placeholder for
 * the real provider, wires the fs watcher and the storePath setting change,
 * and hands the refresh/filter hooks to commands.ts.
 */
export function registerStoreTree(context: vscode.ExtensionContext): void {
  const provider = new StoreTreeProvider();
  const treeView = vscode.window.createTreeView(STORE_VIEW_ID, {
    treeDataProvider: provider,
    showCollapseAll: true,
  });
  treeView.title = STORE_VIEW_TITLE;

  refresher = () => provider.refresh();
  filterSetter = (filter?: string) => provider.setFilter(filter);
  filterGetter = () => provider.getFilter();

  context.subscriptions.push(
    treeView,
    provider,
    new vscode.Disposable(() => {
      refresher = undefined;
      filterSetter = undefined;
      filterGetter = undefined;
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('brainbag.storePath')) provider.refresh();
    }),
  );
}
