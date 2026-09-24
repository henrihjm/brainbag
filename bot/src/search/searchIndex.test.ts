import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoteStore } from '../store/noteStore.js';
import { FIXTURE_NOTES } from '../store/fixtures.js';
import { SearchIndex } from './searchIndex.js';
import { makeSnippet } from './snippet.js';

// Watcher tests run chokidar in polling mode with a short interval so they
// stay fast and deterministic on filesystems without inotify.
const POLL = { usePolling: true, interval: 50 } as const;

let storeDir = '';
let store: NoteStore;
let index: SearchIndex;

beforeEach(async () => {
  storeDir = await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-search'));
  store = await NoteStore.create(storeDir);
  for (const fixture of FIXTURE_NOTES) {
    const absolute = path.join(storeDir, fixture.relativePath);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, fixture.content, 'utf8');
  }
  index = await SearchIndex.create(store, { watchOptions: POLL });
});

afterEach(async () => {
  await index.close();
  await fs.rm(storeDir, { recursive: true, force: true });
});

describe('SearchIndex.create', () => {
  it('indexes fixture notes present at boot', async () => {
    const hits = await index.search('rollback');
    expect(hits.map((hit) => hit.path)).toContain(
      'ops/deploy-rollback-procedure.md',
    );
    expect(hits[0]?.score).toBeGreaterThan(0);
  });

  it('returns hits with path, title, snippet, and score', async () => {
    const hits = await index.search('rollback');
    const hit = hits[0];
    expect(hit?.title).toBe('Deploy rollback procedure');
    expect(hit?.snippet).toBeDefined();
    expect(typeof hit?.score).toBe('number');
  });

  it('returns an empty list for empty or whitespace queries', async () => {
    expect(await index.search('')).toEqual([]);
    expect(await index.search('   ')).toEqual([]);
  });
});

describe('watcher freshness', () => {
  it('makes a newly written note searchable without restart', async () => {
    await store.write('team/incidents/fresh.md', {
      tags: ['ops'],
      body: '# Fresh incident\n\nThe unique-word quantum-lagrophe happened again.',
    });
    await vi.waitFor(
      async () => {
        const hits = await index.search('quantum-lagrophe');
        expect(hits.map((hit) => hit.path)).toContain(
          'team/incidents/fresh.md',
        );
      },
      { timeout: 5_000, interval: 100 },
    );
  });

  it('drops a deleted note from the index', async () => {
    await store.write('team/incidents/gone.md', {
      tags: [],
      body: '# Gone\n\nZzyqq uncommon-term',
    });
    await vi.waitFor(
      async () => {
        expect((await index.search('Zzyqq')).length).toBe(1);
      },
      { timeout: 5_000, interval: 100 },
    );
    await store.delete('team/incidents/gone.md');
    await vi.waitFor(
      async () => {
        expect((await index.search('Zzyqq')).length).toBe(0);
      },
      { timeout: 5_000, interval: 100 },
    );
  });
});

describe('makeSnippet', () => {
  it('centers the window on the first matching term', () => {
    const body = `Filler sentence. Here is the keyword needle in the middle. ${'Tail '.repeat(40)}`;
    const snippet = makeSnippet(body, 'needle');
    expect(snippet).toContain('needle');
    expect(snippet.length).toBeLessThanOrEqual(125);
  });

  it('falls back to the body opening when the term only matches the title', () => {
    const body = 'Body without the query terms at all. '.repeat(5);
    const snippet = makeSnippet(body, 'title-only');
    expect(snippet.startsWith('Body without')).toBe(true);
    expect(snippet.endsWith('…')).toBe(true);
  });
});
