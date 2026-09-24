import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NoteNotFoundError, NoteStore } from './noteStore.js';
import { VaultError } from '../types/vault.js';
import { FIXTURE_NOTES } from './fixtures.js';

let storeDir = '';

beforeEach(async () => {
  storeDir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-store'));
  for (const fixture of FIXTURE_NOTES) {
    const absolute = path.join(storeDir, fixture.relativePath);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, fixture.content, 'utf8');
  }
});

afterEach(async () => {
  await fs.rm(storeDir, { recursive: true, force: true });
});

describe('NoteStore.create', () => {
  it('refuses to start when the store path is missing, in plain language', async () => {
    await expect(NoteStore.create('/nope/no-such-store')).rejects.toThrow(
      /does not exist or is not readable/,
    );
  });

  it('refuses to start when the store path is a file, not a folder', async () => {
    const filePath = path.join(storeDir, 'not-a-dir.md');
    await fs.writeFile(filePath, 'x', 'utf8');
    await expect(NoteStore.create(filePath)).rejects.toThrow(/is not a folder/);
  });

  it('resolves the real root for status reporting', async () => {
    const store = await NoteStore.create(storeDir);
    expect(store.root).toBe(await fs.realpath(storeDir));
  });
});

describe('write and read', () => {
  it('writes a note with basic-memory front matter and reads it back', async () => {
    const store = await NoteStore.create(storeDir);
    const note = await store.write('team/incidents/rollback.md', {
      tags: ['ops'],
      body: '# Rollback\n\n- [decision] Always redeploy the previous tag',
    });
    expect(note.path).toBe('team/incidents/rollback.md');
    expect(note.title).toBe('Rollback');
    expect(note.tags).toEqual(['ops']);
    const raw = await fs.readFile(
      path.join(storeDir, 'team/incidents/rollback.md'),
      'utf8',
    );
    expect(raw).toContain('title: Rollback');
    expect(raw).toContain('type: note');
    expect(raw).toContain('permalink: rollback');
    expect(raw).not.toContain('Captured from');
  });

  it('appends the attribution footer when attribution is provided', async () => {
    const store = await NoteStore.create(storeDir);
    await store.write(
      'team/incidents/footer.md',
      { tags: [], body: '# Footer note' },
      {
        attribution: {
          platform: 'Discord',
          displayName: 'hana',
          channel: 'incidents',
          capturedAtUtc: '2026-09-24T15:04:05Z',
        },
      },
    );
    const raw = await fs.readFile(
      path.join(storeDir, 'team/incidents/footer.md'),
      'utf8',
    );
    expect(raw).toContain(
      '- [context] Captured from Discord channel incidents via /remember — author: hana, 2026-09-24T15:04:05Z',
    );
  });

  it('accepts an explicit title and derives the permalink from it', async () => {
    const store = await NoteStore.create(storeDir);
    const note = await store.write(
      'explicit.md',
      { tags: [], body: 'No heading.' },
      { title: 'Explicit Title Here' },
    );
    expect(note.title).toBe('Explicit Title Here');
    const raw = await fs.readFile(path.join(storeDir, 'explicit.md'), 'utf8');
    expect(raw).toContain('permalink: explicit-title-here');
  });

  it('refuses writes outside the store (traversal never writes)', async () => {
    const store = await NoteStore.create(storeDir);
    for (const attempt of [
      '../escape.md',
      'a/../../escape.md',
      '/tmp/escape.md',
      '..',
    ]) {
      await expect(
        store.write(attempt, { tags: [], body: 'nope' }),
      ).rejects.toThrow(VaultError);
    }
    expect(await fs.readdir(path.dirname(storeDir))).not.toContain('escape.md');
  });

  it('refuses writes through a symlink that escapes the store', async () => {
    const outside = await fs.mkdtemp(
      path.join(process.cwd(), 'tmp-test-outside'),
    );
    await fs.symlink(outside, path.join(storeDir, 'evil-link'));
    const store = await NoteStore.create(storeDir);
    await expect(
      store.write('evil-link/note.md', { tags: [], body: 'nope' }),
    ).rejects.toThrow(/escapes the store/);
    await fs.rm(outside, { recursive: true, force: true });
  });

  it('rejects non-markdown writes', async () => {
    const store = await NoteStore.create(storeDir);
    await expect(
      store.write('notes.txt', { tags: [], body: 'x' }),
    ).rejects.toThrow(/\.md/);
  });
});

describe('read', () => {
  it('returns a parsed Note for an existing file', async () => {
    const store = await NoteStore.create(storeDir);
    const note = await store.read('ops/deploy-rollback-procedure.md');
    expect(note.title).toBe('Deploy rollback procedure');
    expect(note.tags).toEqual(['ops', 'deploy']);
  });

  it('throws NoteNotFoundError for a missing note', async () => {
    const store = await NoteStore.create(storeDir);
    await expect(store.read('ops/missing.md')).rejects.toBeInstanceOf(
      NoteNotFoundError,
    );
  });

  it('rejects traversal attempts with invalid_input', async () => {
    const store = await NoteStore.create(storeDir);
    const error = await store
      .read('../outside.md')
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(VaultError);
    expect((error as VaultError).kind).toBe('invalid_input');
  });

  it('rejects reads through symlinks pointing outside the store', async () => {
    const outside = await fs.mkdtemp(
      path.join(process.cwd(), 'tmp-test-outside'),
    );
    await fs.writeFile(path.join(outside, 'secret.md'), 'secret body', 'utf8');
    await fs.symlink(outside, path.join(storeDir, 'leak-link'));
    const store = await NoteStore.create(storeDir);
    await expect(store.read('leak-link/secret.md')).rejects.toThrow(
      /escapes the store/,
    );
    await fs.rm(outside, { recursive: true, force: true });
  });
});

describe('list and delete', () => {
  it('lists only markdown notes, most recently modified first', async () => {
    const store = await NoteStore.create(storeDir);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await store.write('people/latest.md', { tags: [], body: '# Latest' });
    const notes = await store.list();
    expect(notes[0]?.path).toBe('people/latest.md');
    expect(notes.map((note) => note.path)).toContain(
      'ops/deploy-rollback-procedure.md',
    );
    expect(notes.every((note) => note.path.endsWith('.md'))).toBe(true);
  });

  it('deletes a note and reports missing notes as NoteNotFoundError', async () => {
    const store = await NoteStore.create(storeDir);
    await store.delete('people/onboarding-checklist.md');
    await expect(
      store.read('people/onboarding-checklist.md'),
    ).rejects.toBeInstanceOf(NoteNotFoundError);
    await expect(
      store.delete('people/onboarding-checklist.md'),
    ).rejects.toBeInstanceOf(NoteNotFoundError);
  });
});
