import { mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import * as path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_STORE_PATH, StorePathError, StorePaths } from './storePaths';

describe('StorePaths', () => {
  let scratchRoot: string;
  let fakeHome: string;

  beforeEach(async () => {
    scratchRoot = await mkdtemp(path.join(tmpdir(), 'brainbag-store-'));
    fakeHome = path.join(scratchRoot, 'home');
    await mkdir(fakeHome);
  });

  describe('resolve', () => {
    it('falls back to the manifest default when the setting is unset or blank', () => {
      expect(new StorePaths({ homeDir: fakeHome }).resolve()).toBe(path.join(fakeHome, 'basic-memory'));
      expect(new StorePaths({ homeDir: fakeHome, settingValue: '' }).resolve()).toBe(
        path.join(fakeHome, 'basic-memory'),
      );
      expect(new StorePaths({ homeDir: fakeHome, settingValue: '  ' }).resolve()).toBe(
        path.join(fakeHome, 'basic-memory'),
      );
      expect(DEFAULT_STORE_PATH).toBe('~/basic-memory');
    });

    it('expands a leading tilde against the provided home directory', () => {
      const paths = new StorePaths({ settingValue: '~/basic-memory', homeDir: fakeHome });
      expect(paths.resolve()).toBe(path.join(fakeHome, 'basic-memory'));
      expect(new StorePaths({ settingValue: '~', homeDir: fakeHome }).resolve()).toBe(fakeHome);
    });

    it('keeps an absolute setting as-is', () => {
      const absolute = path.join(scratchRoot, 'store');
      expect(new StorePaths({ settingValue: absolute }).resolve()).toBe(path.normalize(absolute));
    });

    it('refuses repo-relative settings — the store never lives in the repo', () => {
      for (const relative of ['notes', './notes', '../notes', 'basic-memory']) {
        expect(() => new StorePaths({ settingValue: relative }).resolve()).toThrowError(StorePathError);
        try {
          new StorePaths({ settingValue: relative }).resolve();
        } catch (err) {
          expect((err as StorePathError).kind).toBe('NOT_ABSOLUTE');
          expect((err as Error).message).toContain('brainbag.storePath');
        }
      }
    });

    it('refuses ~user paths it cannot resolve portably', () => {
      expect(() => new StorePaths({ settingValue: '~henri/notes' }).resolve()).toThrowError(/~henri\/notes/);
    });

    it('expands the default against the real homedir when no overrides are given', () => {
      expect(new StorePaths().resolve()).toBe(path.join(homedir(), 'basic-memory'));
    });
  });

  describe('exists / isReadable / check', () => {
    it('reports a missing store calmly', async () => {
      const paths = new StorePaths({ settingValue: path.join(scratchRoot, 'nope'), homeDir: fakeHome });
      await expect(paths.exists()).resolves.toBe(false);
      await expect(paths.isReadable()).resolves.toBe(false);
      await expect(paths.check()).resolves.toEqual({
        resolvedPath: path.join(scratchRoot, 'nope'),
        exists: false,
        readable: false,
      });
    });

    it('reports an existing readable store', async () => {
      const store = path.join(scratchRoot, 'store');
      await mkdir(store);
      const paths = new StorePaths({ settingValue: store, homeDir: fakeHome });
      await expect(paths.check()).resolves.toEqual({ resolvedPath: store, exists: true, readable: true });
    });

    it('reports a non-absolute setting as the calm configuration state', async () => {
      const paths = new StorePaths({ settingValue: 'notes', homeDir: fakeHome });
      await expect(paths.check()).resolves.toEqual({ resolvedPath: 'notes', exists: false, readable: false });
    });
  });

  describe('listNotes', () => {
    it('indexes .md files recursively with store-relative paths and folders', async () => {
      const store = path.join(scratchRoot, 'store');
      await mkdir(path.join(store, 'engineering', 'deep'), { recursive: true });
      await mkdir(path.join(store, '.obsidian'), { recursive: true });
      await writeFile(path.join(store, 'root.md'), '# root');
      await writeFile(path.join(store, 'engineering', 'auth.md'), '# auth');
      await writeFile(path.join(store, 'engineering', 'deep', 'nested.markdown'), '# nested');
      await writeFile(path.join(store, 'README.txt'), 'not a note');
      await writeFile(path.join(store, '.obsidian', 'hidden.md'), 'config, not a note');

      const notes = await new StorePaths({ settingValue: store }).listNotes();

      expect(notes.map((note) => note.storeRelativePath)).toEqual([
        'engineering/auth.md',
        'engineering/deep/nested.markdown',
        'root.md',
      ]);
      expect(notes.find((note) => note.fileName === 'auth.md')).toMatchObject({
        folder: 'engineering',
        absolutePath: path.join(store, 'engineering', 'auth.md'),
      });
      expect(notes.find((note) => note.fileName === 'root.md')?.folder).toBe('');
      for (const note of notes) {
        expect(note.mtimeMs).toBeTypeOf('number');
        expect(note.sizeBytes).toBeGreaterThan(0);
      }
    });

    it('sorts deterministically by store-relative path', async () => {
      const store = path.join(scratchRoot, 'store');
      await mkdir(store);
      for (const name of ['zeta.md', 'alpha.md', 'mike.md']) {
        await writeFile(path.join(store, name), name);
      }
      const notes = await new StorePaths({ settingValue: store }).listNotes();
      expect(notes.map((note) => note.fileName)).toEqual(['alpha.md', 'mike.md', 'zeta.md']);
    });

    it('throws the typed MISSING error for a nonexistent store', async () => {
      const paths = new StorePaths({ settingValue: path.join(scratchRoot, 'nope') });
      await expect(paths.listNotes()).rejects.toMatchObject({ kind: 'MISSING' });
    });

    it('returns an empty list for an empty store', async () => {
      const store = path.join(scratchRoot, 'empty-store');
      await mkdir(store);
      await expect(new StorePaths({ settingValue: store }).listNotes()).resolves.toEqual([]);
    });
  });

  describe('recentNotes', () => {
    it('returns the most recently modified notes, newest first', async () => {
      const store = path.join(scratchRoot, 'store');
      await mkdir(store);
      const old = path.join(store, 'old.md');
      const middle = path.join(store, 'middle.md');
      const fresh = path.join(store, 'fresh.md');
      await writeFile(old, 'old');
      await writeFile(middle, 'middle');
      await writeFile(fresh, 'fresh');

      const now = new Date();
      await utimes(old, now, new Date(now.getTime() - 60_000));
      await utimes(middle, now, new Date(now.getTime() - 30_000));
      await utimes(fresh, now, now);

      const recent = await new StorePaths({ settingValue: store }).recentNotes(2);
      expect(recent.map((note) => note.fileName)).toEqual(['fresh.md', 'middle.md']);
    });
  });
});
