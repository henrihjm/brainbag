import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const vscode = vi.hoisted(() => {
  const state = { storePath: '' };
  return {
    state,
    TreeItem: class {
      label: unknown;
      collapsibleState: unknown;
      [key: string]: unknown;
      constructor(label: unknown, collapsibleState?: unknown) {
        this.label = label;
        this.collapsibleState = collapsibleState;
      }
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ThemeIcon: class {
      id: string;
      constructor(id: string) {
        this.id = id;
      }
    },
    Uri: {
      file: (fsPath: string) => ({ fsPath, scheme: 'file' }),
    },
    RelativePattern: class {
      base: unknown;
      pattern: string;
      constructor(base: unknown, pattern: string) {
        this.base = base;
        this.pattern = pattern;
      }
    },
    EventEmitter: class {
      event = () => () => {};
      fire = () => {};
      dispose = () => {};
    },
    Disposable: class {
      private fn: (() => void) | undefined;
      constructor(fn?: () => void) {
        this.fn = fn;
      }
      dispose(): void {
        this.fn?.();
      }
    },
    window: {
      createTreeView: vi.fn(() => ({ title: '', dispose: () => {} })),
    },
    workspace: {
      getConfiguration: vi.fn(() => ({
        get: (key: string) => (key === 'storePath' ? state.storePath : undefined),
      })),
      createFileSystemWatcher: vi.fn(() => ({
        onDidChange: vi.fn(),
        onDidCreate: vi.fn(),
        onDidDelete: vi.fn(),
        dispose: vi.fn(),
      })),
      onDidChangeConfiguration: vi.fn(),
    },
  };
});

vi.mock('vscode', () => vscode);

import type { ExtensionContext } from 'vscode';
import {
  STORE_VIEW_ID,
  getStoreTreeFilter,
  registerStoreTree,
  refreshStoreTree,
  setStoreTreeFilter,
} from './tree';

interface ProviderShape {
  getChildren(element?: unknown): Promise<unknown[]>;
  getTreeItem(element: unknown): unknown;
}

interface WatcherShape {
  onDidChange: ReturnType<typeof vi.fn>;
  onDidCreate: ReturnType<typeof vi.fn>;
  onDidDelete: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
}

interface Captured {
  provider: ProviderShape;
  watcher: WatcherShape | undefined;
  configHandler: (event: { affectsConfiguration: (section: string) => boolean }) => void;
  subscriptions: unknown[];
}

/** Activates the tree against the current fixture store path and captures the seams. */
function activateTree(): Captured {
  const subscriptions: unknown[] = [];
  registerStoreTree({ subscriptions } as unknown as ExtensionContext);
  const viewCall = vscode.window.createTreeView.mock.calls.at(-1) as unknown as [
    string,
    { treeDataProvider: ProviderShape },
  ];
  if (!viewCall) throw new Error('createTreeView was not called');
  // The watcher is the mock's RETURN value, and it exists only once a ready
  // load resolves — absence is valid here.
  const watcher = (vscode.workspace.createFileSystemWatcher.mock.results.at(-1)?.value ??
    undefined) as WatcherShape | undefined;
  const configHandler = vscode.workspace.onDidChangeConfiguration.mock.calls.at(-1)?.[0] as Captured['configHandler'];
  if (!configHandler) throw new Error('onDidChangeConfiguration was not registered');
  return { provider: viewCall[1].treeDataProvider, watcher, configHandler, subscriptions };
}

/** The last registered provider — the hooks mutate the live instance. */
function lastProvider(): ProviderShape {
  const viewCall = vscode.window.createTreeView.mock.calls.at(-1) as unknown as [
    string,
    { treeDataProvider: ProviderShape },
  ];
  return viewCall[1].treeDataProvider;
}

describe('registerStoreTree (real provider)', () => {
  let scratchRoot: string;
  let store: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    scratchRoot = await mkdtemp(path.join(tmpdir(), 'brainbag-view-'));
    store = path.join(scratchRoot, 'store');
    vscode.state.storePath = store;
  });

  async function seed(relative: string, ageMs: number): Promise<void> {
    const absolute = path.join(store, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, `# ${relative}`);
    const now = new Date();
    await utimes(absolute, now, new Date(now.getTime() - ageMs));
  }

  it('registers the manifest-declared view id and pushes disposables', () => {
    const { subscriptions } = activateTree();
    const viewCall = vscode.window.createTreeView.mock.calls.at(-1) as unknown as [string, unknown];
    expect(viewCall[0]).toBe(STORE_VIEW_ID);
    expect(subscriptions.length).toBeGreaterThanOrEqual(3);
  });

  it('renders Recent above the folder hierarchy for a populated store', async () => {
    await seed('root.md', 5_000);
    await seed('engineering/auth-rate-limiting.md', 60_000);
    await seed('product/launch-notes.md', 30_000);

    const { provider } = activateTree();
    const top = (await provider.getChildren()) as Array<{ kind: string; id: string }>;

    expect(top.map((node) => node.id)).toEqual([
      'recent',
      'folder:engineering',
      'folder:product',
      'hierarchy:root.md',
    ]);
    const recent = top[0];
    const recentChildren = (await provider.getChildren(recent)) as Array<{ label: string }>;
    expect(recentChildren.map((node) => node.label)).toEqual([
      'root.md',
      'launch-notes.md',
      'auth-rate-limiting.md',
    ]);
  });

  it('a note click opens the file: vscode.open with the absolute path', async () => {
    await seed('engineering/auth-rate-limiting.md', 60_000);
    const { provider } = activateTree();
    const top = (await provider.getChildren()) as Array<{ kind: string }>;
    const folders = top.filter((node) => node.kind === 'folder');
    const children = (await provider.getChildren(folders[0])) as Array<{ kind: string }>;
    const notes = children.filter((node) => node.kind === 'note');
    const item = provider.getTreeItem(notes[0]) as {
      command?: { command: string; arguments?: Array<{ fsPath: string }> };
    };
    expect(item.command?.command).toBe('vscode.open');
    expect(item.command?.arguments?.[0]?.fsPath).toBe(path.join(store, 'engineering/auth-rate-limiting.md'));
  });

  it('recent rows show a relative age as their description', async () => {
    await seed('root.md', 1_000);
    const { provider } = activateTree();
    const top = (await provider.getChildren()) as Array<{ kind: string }>;
    const recentChildren = (await provider.getChildren(top[0])) as Array<Record<string, unknown>>;
    // Relative age is a view concern — read it off the rendered TreeItem.
    const rendered = provider.getTreeItem(recentChildren[0]) as { description?: string };
    expect(rendered.description).toBe('just now');
  });

  it('the filter narrows the tree to a flat match list and the hook reports it', async () => {
    await seed('engineering/auth-rate-limiting.md', 60_000);
    await seed('product/launch-notes.md', 30_000);
    activateTree();

    setStoreTreeFilter('AUTH');
    expect(getStoreTreeFilter()).toBe('AUTH');
    const filtered = (await lastProvider().getChildren()) as Array<{ kind: string; id: string }>;
    expect(filtered.map((node) => node.id)).toEqual(['filtered:engineering/auth-rate-limiting.md']);

    setStoreTreeFilter(undefined);
    expect(getStoreTreeFilter()).toBeUndefined();
  });

  it('a filter with no matches renders the no-match message plus actions', async () => {
    await seed('root.md', 1_000);
    activateTree();
    setStoreTreeFilter('zzz');
    const nodes = (await lastProvider().getChildren()) as Array<{ kind: string; message?: { kind: string } }>;
    expect(nodes[0]).toMatchObject({ kind: 'message', message: { kind: 'no-match' } });
    expect(nodes.filter((node) => node.kind === 'action')).toHaveLength(2);
  });

  it('an empty store renders the calm empty state with action rows', async () => {
    await mkdir(store);
    const { provider } = activateTree();
    const nodes = (await provider.getChildren()) as Array<{ kind: string; message?: { kind: string } }>;
    expect(nodes[0]).toMatchObject({ kind: 'message', message: { kind: 'empty' } });
    expect(nodes.filter((node) => node.kind === 'action')).toHaveLength(2);
  });

  it('a missing store renders the missing state — never an error', async () => {
    vscode.state.storePath = path.join(scratchRoot, 'nope');
    const { provider } = activateTree();
    const nodes = (await provider.getChildren()) as Array<{ kind: string; message?: { kind: string } }>;
    expect(nodes[0]).toMatchObject({ kind: 'message', message: { kind: 'missing' } });
    expect(nodes.filter((node) => node.kind === 'action')).toHaveLength(2);
  });

  it('a relative storePath renders the not-configured state', async () => {
    vscode.state.storePath = 'notes';
    const { provider } = activateTree();
    const nodes = (await provider.getChildren()) as Array<{ kind: string; message?: { kind: string } }>;
    expect(nodes[0]).toMatchObject({ kind: 'message', message: { kind: 'not-configured' } });
  });

  it('watcher events debounce into a refresh that picks up new notes', async () => {
    await seed('root.md', 1_000);
    const { provider } = activateTree();

    // The watcher appears only once the ready load resolves.
    await seed('fresh.md', 0);
    await vi.waitFor(() => expect(vscode.workspace.createFileSystemWatcher).toHaveBeenCalled());
    const watcher = vscode.workspace.createFileSystemWatcher.mock.results.at(-1)?.value as WatcherShape;
    (watcher.onDidCreate.mock.calls.at(-1)?.[0] as () => void)();
    await new Promise((resolve) => setTimeout(resolve, 450));

    const top = (await provider.getChildren()) as Array<{ kind: string }>;
    const recentChildren = (await provider.getChildren(top[0])) as Array<{ label: string }>;
    expect(recentChildren.map((node) => node.label)).toContain('fresh.md');
  });

  it('a storePath setting change reloads from the new store', async () => {
    await seed('root.md', 1_000);
    const { provider, configHandler } = activateTree();

    const otherStore = path.join(scratchRoot, 'other');
    await mkdir(otherStore);
    await writeFile(path.join(otherStore, 'elsewhere.md'), '# elsewhere');
    vscode.state.storePath = otherStore;

    configHandler({ affectsConfiguration: (section: string) => section === 'brainbag.storePath' });
    const top = (await provider.getChildren()) as Array<{ kind: string; id: string }>;
    expect(top.map((node) => node.id)).toContain('hierarchy:elsewhere.md');
  });
});

// refreshStoreTree goes through the module hook commands.ts wires up.
describe('refreshStoreTree hook', () => {
  it('reloads the tree from disk', async () => {
    const scratch = await mkdtemp(path.join(tmpdir(), 'brainbag-hook-'));
    const hookStore = path.join(scratch, 'store');
    await mkdir(hookStore);
    vscode.state.storePath = hookStore;
    activateTree();

    await writeFile(path.join(hookStore, 'hooked.md'), '# hooked');
    refreshStoreTree();

    const top = (await lastProvider().getChildren()) as Array<{ kind: string; id: string }>;
    expect(top.map((node) => node.id)).toContain('hierarchy:hooked.md');
  });
});
