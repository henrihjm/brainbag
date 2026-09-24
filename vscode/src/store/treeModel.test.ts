import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

import type { NoteFileInfo } from './storePaths';
import { StorePaths } from './storePaths';
import {
  RECENT_LIMIT,
  buildStoreTree,
  calmStateForIssue,
  emptyStoreState,
  formatRelativeAge,
  loadStoreModel,
  matchesFilter,
  messageNodes,
  noMatchState,
  type StoreNode,
} from './treeModel';

describe('buildStoreTree against a fixture store', () => {
  let scratchRoot: string;
  let store: string;
  let paths: StorePaths;

  beforeEach(async () => {
    scratchRoot = await mkdtemp(path.join(tmpdir(), 'brainbag-tree-'));
    store = path.join(scratchRoot, 'store');
    paths = new StorePaths({ settingValue: store });
  });

  /** Writes a note and pins its mtime so Recent ordering is deterministic. */
  async function seed(relative: string, ageMs: number): Promise<void> {
    const absolute = path.join(store, relative);
    await mkdir(path.dirname(absolute), { recursive: true });
    await writeFile(absolute, `# ${relative}`);
    const now = new Date();
    await utimes(absolute, now, new Date(now.getTime() - ageMs));
  }

  async function seedStandardStore(): Promise<void> {
    await seed('root.md', 5_000);
    await seed('engineering/auth-rate-limiting.md', 60_000);
    await seed('engineering/deep/nested.markdown', 120_000);
    await seed('product/launch-notes.md', 30_000);
  }

  it('renders a Recent section (mtime-desc, capped) above the folder hierarchy', async () => {
    await seedStandardStore();
    const tree = buildStoreTree(await paths.listNotes());

    expect(tree).toHaveLength(4);
    const [recent, ...hierarchy] = tree;
    expect(recent).toMatchObject({ kind: 'section', label: 'Recent', id: 'recent' });

    const recentNotes = recent.kind === 'section' ? recent.children : [];
    expect(recentNotes.map((node) => (node.kind === 'note' ? node.label : undefined))).toEqual([
      'root.md',
      'launch-notes.md',
      'auth-rate-limiting.md',
      'nested.markdown',
    ]);

    const hierarchyIds = hierarchy.map((node) => node.id);
    expect(hierarchyIds).toEqual(['folder:engineering', 'folder:product', 'hierarchy:root.md']);
  });

  it('nests subfolders under folders and keeps notes in their folders', async () => {
    await seedStandardStore();
    const tree = buildStoreTree(await paths.listNotes());

    const engineering = tree.find((node) => node.id === 'folder:engineering');
    expect(engineering?.kind).toBe('folder');
    const engineeringChildren =
      engineering?.kind === 'folder' ? engineering.children.map((child) => child.id) : [];
    expect(engineeringChildren).toEqual([
      'folder:engineering/deep',
      'hierarchy:engineering/auth-rate-limiting.md',
    ]);

    const deep = engineering?.kind === 'folder' ? engineering.children[0] : undefined;
    expect(deep?.kind).toBe('folder');
    expect(deep?.kind === 'folder' ? deep.children.map((child) => child.id) : []).toEqual([
      'hierarchy:engineering/deep/nested.markdown',
    ]);
  });

  it('caps Recent at 10 notes while the hierarchy still lists every note', async () => {
    for (let index = 0; index < RECENT_LIMIT + 2; index++) {
      await seed(`note-${String(index).padStart(2, '0')}.md`, (index + 1) * 1_000);
    }
    const tree = buildStoreTree(await paths.listNotes());

    const recent = tree[0];
    expect(recent.kind).toBe('section');
    expect(recent.kind === 'section' ? recent.children : []).toHaveLength(RECENT_LIMIT);
    // note-00 carries the smallest age, i.e. the newest mtime.
    const newest = recent.kind === 'section' ? recent.children[0] : undefined;
    expect(newest?.kind === 'note' ? newest.label : undefined).toBe('note-00.md');
    const hierarchyNotes = tree.filter((node) => node.id.startsWith('hierarchy:'));
    expect(hierarchyNotes).toHaveLength(RECENT_LIMIT + 2);
  });

  it('gives the same note distinct identities in Recent and the hierarchy', async () => {
    await seedStandardStore();
    const tree = buildStoreTree(await paths.listNotes());
    const ids = tree.flatMap(function collect(node): string[] {
      return [node.id, ...('children' in node ? node.children.flatMap(collect) : [])];
    });
    expect(ids.filter((id) => id.endsWith('auth-rate-limiting.md'))).toEqual([
      'recent:engineering/auth-rate-limiting.md',
      'hierarchy:engineering/auth-rate-limiting.md',
    ]);
  });
});

describe('buildStoreTree filtering', () => {
  const note = (storeRelativePath: string, mtimeMs = 1_000): NoteFileInfo => ({
    absolutePath: `/store/${storeRelativePath}`,
    storeRelativePath,
    folder: storeRelativePath.includes('/') ? storeRelativePath.slice(0, storeRelativePath.lastIndexOf('/')) : '',
    fileName: path.posix.basename(storeRelativePath),
    mtimeMs,
    sizeBytes: 10,
  });

  it('narrows to a flat list of matching file names, case-insensitively', () => {
    const notes = [note('engineering/auth.md'), note('engineering/AUTHZ.md'), note('product/launch.md')];
    const tree = buildStoreTree(notes, { filter: 'auth' });

    expect(tree.every((node) => node.kind === 'note')).toBe(true);
    // Filtered rows are a flat list, sorted by store-relative path.
    expect(tree.map((node) => (node.kind === 'note' ? node.id : ''))).toEqual([
      'filtered:engineering/AUTHZ.md',
      'filtered:engineering/auth.md',
    ]);
  });

  it('matches on the file name only, not folder names', () => {
    const notes = [note('engineering/engineering-notes.md'), note('product/launch.md')];
    const tree = buildStoreTree(notes, { filter: 'engineering' });
    expect(tree.map((node) => (node.kind === 'note' ? node.id : ''))).toEqual([
      'filtered:engineering/engineering-notes.md',
    ]);
  });

  it('renders a no-match message with a Clear Filter action when nothing matches', () => {
    const tree = buildStoreTree([note('a.md')], { filter: 'zzz' });

    expect(tree[0]).toMatchObject({ kind: 'message', message: { kind: 'no-match' } });
    const actions = tree.filter((node) => node.kind === 'action');
    expect(actions).toHaveLength(2);
    const first = actions[0];
    expect(first.kind === 'action' ? first.action : undefined).toMatchObject({
      title: 'Clear Filter',
      command: 'brainbag.filterStore',
      args: [{ clear: true }],
    });
  });

  it('matchesFilter ignores surrounding whitespace in the filter', () => {
    expect(matchesFilter(note('auth.md'), '  AUTH  ')).toBe(true);
    expect(matchesFilter(note('auth.md'), 'launch')).toBe(false);
  });
});

describe('loadStoreModel calm states', () => {
  let scratchRoot: string;

  beforeEach(async () => {
    scratchRoot = await mkdtemp(path.join(tmpdir(), 'brainbag-calm-'));
  });

  it('reports a ready store with its notes', async () => {
    const store = path.join(scratchRoot, 'store');
    await mkdir(store);
    await writeFile(path.join(store, 'auth.md'), '# auth');
    const load = await loadStoreModel(new StorePaths({ settingValue: store }));
    expect(load.state).toBe('ready');
    expect(load.state === 'ready' ? load.notes : []).toHaveLength(1);
  });

  it('reports a missing store with settings + retry actions', async () => {
    const store = path.join(scratchRoot, 'nope');
    const load = await loadStoreModel(new StorePaths({ settingValue: store }));
    expect(load.state).toBe('degraded');
    expect(load.state === 'degraded' ? load.message.kind : undefined).toBe('missing');
    expect(
      load.state === 'degraded' ? load.message.actions.map((action) => action.command) : [],
    ).toEqual(['brainbag.openStoreSettings', 'brainbag.refreshStore']);
  });

  it('reports a misconfigured (relative) path with an Open Store Settings action', async () => {
    const load = await loadStoreModel(new StorePaths({ settingValue: 'notes', homeDir: scratchRoot }));
    expect(load.state).toBe('degraded');
    expect(load.state === 'degraded' ? load.message.kind : undefined).toBe('not-configured');
    expect(load.state === 'degraded' ? load.message.message : '').toContain('brainbag.storePath');
  });

  it('reports an empty store with capture + open-folder actions', async () => {
    const store = path.join(scratchRoot, 'empty');
    await mkdir(store);
    const load = await loadStoreModel(new StorePaths({ settingValue: store }));
    expect(load.state).toBe('degraded');
    expect(load.state === 'degraded' ? load.message.kind : undefined).toBe('empty');
    expect(
      load.state === 'degraded' ? load.message.actions.map((action) => action.command) : [],
    ).toEqual(['brainbag.captureSelection', 'brainbag.openStoreFolder']);
  });

  it('folds an unexpected read failure into a calm retryable message', async () => {
    const load = await loadStoreModel({
      resolve: () => '/store',
      listNotes: async () => {
        throw new Error('EIO: i/o error');
      },
    });
    expect(load.state).toBe('degraded');
    expect(load.state === 'degraded' ? load.message.kind : undefined).toBe('unexpected');
    expect(load.state === 'degraded' ? load.message.message : '').toContain('EIO');
    expect(load.state === 'degraded' ? load.message.actions[0] : undefined).toMatchObject({
      title: 'Retry',
      command: 'brainbag.refreshStore',
    });
  });

  it('renders a degraded state as one message row plus one row per action', () => {
    const nodes = messageNodes(emptyStoreState('/store'));
    expect(nodes[0].kind).toBe('message');
    expect(nodes).toHaveLength(3);
    expect(nodes.slice(1).every((node) => node.kind === 'action')).toBe(true);
  });
});

describe('calm-state descriptor helpers', () => {
  it('maps not-readable to a retry action (permissions are the user’s fix)', () => {
    const message = calmStateForIssue('not-readable', 'denied');
    expect(message.kind).toBe('not-readable');
    expect(message.actions).toEqual([{ title: 'Retry', command: 'brainbag.refreshStore' }]);
  });

  it('builds the no-match state from the filter text', () => {
    expect(noMatchState('auth')).toMatchObject({
      kind: 'no-match',
      message: 'No notes match “auth”.',
    });
  });
});

describe('formatRelativeAge', () => {
  const now = Date.parse('2026-09-24T12:00:00Z');

  it('formats the fresh-to-stale ladder', () => {
    expect(formatRelativeAge(now - 30_000, now)).toBe('just now');
    expect(formatRelativeAge(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeAge(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatRelativeAge(now - 2 * 86_400_000, now)).toBe('2d ago');
  });

  it('falls back to a stable ISO date beyond a week', () => {
    expect(formatRelativeAge(Date.parse('2026-09-01T00:00:00Z'), now)).toBe('2026-09-01');
  });

  it('never goes negative for clock skew', () => {
    expect(formatRelativeAge(now + 5_000, now)).toBe('just now');
  });
});

// The provider renders every node kind — walk a mixed fixture once so a
// structural regression in any branch fails here, not only in the view.
describe('buildStoreTree structural invariants', () => {
  it('every node kind carries an id and folders/sections carry children arrays', () => {
    const note = (rel: string): NoteFileInfo => ({
      absolutePath: `/store/${rel}`,
      storeRelativePath: rel,
      folder: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '',
      fileName: path.posix.basename(rel),
      mtimeMs: 1,
      sizeBytes: 1,
    });
    const tree: StoreNode[] = buildStoreTree([note('a/b.md'), note('root.md')], { recentLimit: 1 });
    const walk = (nodes: StoreNode[]): void => {
      for (const node of nodes) {
        expect(node.id).toBeTruthy();
        if (node.kind === 'folder' || node.kind === 'section') {
          expect(Array.isArray(node.children)).toBe(true);
        }
        if ('children' in node) walk(node.children);
      }
    };
    walk(tree);
  });
});
