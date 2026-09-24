import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NoteStore } from '../store/noteStore.js';
import { buildDigest } from './digest.js';
import { inFolder, normalizeFolder } from './folder.js';

const NOW = new Date('2026-09-24T12:00:00Z');

let storeDir = '';
let store: NoteStore;

beforeEach(async () => {
  storeDir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-digest'));
  store = await NoteStore.create(storeDir);
});

afterEach(async () => {
  await fs.rm(storeDir, { recursive: true, force: true });
});

async function seedNote(relativePath: string, mtime: Date): Promise<void> {
  const absolute = path.join(storeDir, relativePath);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  await fs.writeFile(
    absolute,
    `# ${path.basename(relativePath, '.md')}\n`,
    'utf8',
  );
  await fs.utimes(absolute, mtime, mtime);
}

describe('buildDigest — golden output', () => {
  it('renders recent notes newest-first with the exact expected text', async () => {
    await seedNote(
      'team/incidents/incident-a.md',
      new Date('2026-09-24T10:00:00Z'),
    );
    await seedNote(
      'team/incidents/incident-b.md',
      new Date('2026-09-23T09:30:00Z'),
    );
    const result = await buildDigest(store, {
      folder: 'team/incidents',
      windowDays: 7,
      now: NOW,
    });
    expect(result.markdown).toBe(
      '**Digest — team/incidents** (last 7 days)\n\n' +
        '- **incident-a** — `team/incidents/incident-a.md` — 2026-09-24\n' +
        '- **incident-b** — `team/incidents/incident-b.md` — 2026-09-23',
    );
    expect(result.included).toHaveLength(2);
    expect(result.omitted).toBe(0);
  });

  it('renders the nothing-new line for an empty window', async () => {
    const result = await buildDigest(store, {
      folder: 'team/incidents',
      windowDays: 7,
      now: NOW,
    });
    expect(result.markdown).toBe(
      'Nothing new in team/incidents in the last 7 days.',
    );
    expect(result.included).toHaveLength(0);
  });

  it('caps listed notes and reports the omission', async () => {
    await seedNote('team/incidents/a.md', new Date('2026-09-24T10:00:00Z'));
    await seedNote('team/incidents/b.md', new Date('2026-09-24T09:00:00Z'));
    const result = await buildDigest(store, {
      folder: 'team/incidents',
      windowDays: 7,
      now: NOW,
      limit: 1,
    });
    expect(result.included).toHaveLength(1);
    expect(result.omitted).toBe(1);
    expect(result.markdown).toContain('team/incidents/a.md');
    expect(result.markdown).toContain(
      '_…and 1 older note in this window omitted._',
    );
  });

  it('includes a note exactly at the window boundary', async () => {
    await seedNote('team/incidents/edge.md', new Date('2026-09-17T12:00:00Z'));
    const result = await buildDigest(store, {
      folder: 'team/incidents',
      windowDays: 7,
      now: NOW,
    });
    expect(result.included.map((note) => note.path)).toContain(
      'team/incidents/edge.md',
    );
  });

  it('excludes notes from sibling folders and prefix-colliding folders', async () => {
    await seedNote('teamx/collide.md', new Date('2026-09-24T10:00:00Z'));
    await seedNote('team/incidents/inner.md', new Date('2026-09-24T10:00:00Z'));
    const result = await buildDigest(store, {
      folder: 'team/incidents',
      windowDays: 7,
      now: NOW,
    });
    expect(result.included.map((note) => note.path)).toEqual([
      'team/incidents/inner.md',
    ]);
  });
});

describe('inFolder / normalizeFolder', () => {
  it.each([
    ['team/incidents/a.md', 'team/incidents', true],
    ['team/incidents/a.md', 'team/', true],
    ['team/incidents/a.md', '', true],
    ['team/incidents/a.md', '.', true],
    ['team/incidents/a.md', 'team', true],
    ['teamx/a.md', 'team', false],
    ['team/incidents/a.md', 'team/decisions', false],
    ['team/incidents', 'team/incidents', true],
  ])('inFolder(%j, %j) → %j', (notePath, folder, expected) => {
    expect(inFolder(notePath, folder)).toBe(expected);
  });

  it('normalizes slashes, leading and trailing separators', () => {
    expect(normalizeFolder('team/incidents/')).toBe('team/incidents');
    expect(normalizeFolder('/team/incidents')).toBe('team/incidents');
    expect(normalizeFolder('team\\incidents')).toBe('team/incidents');
  });
});
