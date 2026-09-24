import { describe, expect, it, vi } from 'vitest';

import type { SearchHit } from './mcpClient';
import { ServerStartFailed, ToolFailed, UvxMissing } from './mcpClient';
import {
  SEARCH_LIMIT,
  excerptDetail,
  fetchSearchHits,
  findNoteForPermalink,
  resolveHitPath,
  searchNotice,
  toSearchPreviews,
} from './searchModel';
import type { NoteFileInfo } from './storePaths';

/** A McpClient mock that only implements the search surface the path touches. */
function mockClient(searchNotes: (query: string, limit?: number) => Promise<SearchHit[]>) {
  return { searchNotes: vi.fn(searchNotes) };
}

const hit = (overrides: Partial<SearchHit> = {}): SearchHit => ({
  permalink: 'auth-rate-limiting',
  title: 'Auth rate limiting',
  excerpt: '- [decision] Token bucket over fixed window\n\nRate limit every write path.',
  folder: 'engineering',
  observations: ['- [decision] Token bucket over fixed window'],
  ...overrides,
});

describe('fetchSearchHits with a mocked McpClient', () => {
  it('trims the query and caps results at SEARCH_LIMIT', async () => {
    const client = mockClient(async () => []);
    const outcome = await fetchSearchHits(client, '  auth rate limiting  ');

    expect(outcome.ok).toBe(true);
    expect(client.searchNotes).toHaveBeenCalledWith('auth rate limiting', SEARCH_LIMIT);
    expect(SEARCH_LIMIT).toBe(20);
  });

  it('short-circuits an empty query without touching the server', async () => {
    const client = mockClient(async () => []);
    await fetchSearchHits(client, '   ');
    expect(client.searchNotes).not.toHaveBeenCalled();
  });

  it('returns the hits on success', async () => {
    const client = mockClient(async () => [hit()]);
    const outcome = await fetchSearchHits(client, 'auth');
    expect(outcome.ok).toBe(true);
    expect(outcome.ok ? outcome.hits : []).toHaveLength(1);
    expect(outcome.ok ? outcome.hits[0]?.permalink : '').toBe('auth-rate-limiting');
  });

  it('maps a missing uvx to the uvx-missing outcome with the installer hint', async () => {
    const client = mockClient(async () => {
      throw new UvxMissing();
    });
    const outcome = await fetchSearchHits(client, 'auth');
    expect(outcome).toMatchObject({ ok: false, reason: 'uvx-missing' });
    expect(outcome.ok ? undefined : outcome.hint).toContain('astral.sh/uv/install.sh');
  });

  it('maps a server-start failure to the server-start outcome', async () => {
    const client = mockClient(async () => {
      throw new ServerStartFailed('basic-memory server stopped (exit code 1).');
    });
    const outcome = await fetchSearchHits(client, 'auth');
    expect(outcome).toMatchObject({ ok: false, reason: 'server-start' });
  });

  it('maps a tool failure to the tool outcome', async () => {
    const client = mockClient(async () => {
      throw new ToolFailed('basic-memory error 400: bad query');
    });
    const outcome = await fetchSearchHits(client, 'auth');
    expect(outcome).toMatchObject({
      ok: false,
      reason: 'tool',
      message: 'basic-memory error 400: bad query',
    });
  });

  it('never rejects — an unknown error becomes a tool outcome', async () => {
    const client = mockClient(async () => {
      throw new Error('boom');
    });
    await expect(fetchSearchHits(client, 'auth')).resolves.toMatchObject({
      ok: false,
      reason: 'tool',
      message: 'boom',
    });
  });
});

describe('toSearchPreviews', () => {
  it('shapes title, permalink, and excerpt for the Quick Pick', () => {
    const previews = toSearchPreviews([hit()]);
    expect(previews).toEqual([
      {
        label: 'Auth rate limiting',
        description: 'auth-rate-limiting',
        detail: '- [decision] Token bucket over fixed window Rate limit every write path.',
        permalink: 'auth-rate-limiting',
        folder: 'engineering',
      },
    ]);
  });

  it('falls back to the permalink when the title is missing', () => {
    const previews = toSearchPreviews([hit({ title: '' })]);
    expect(previews[0]?.label).toBe('auth-rate-limiting');
  });

  it('dedupes repeated permalinks, keeping the first hit', () => {
    const previews = toSearchPreviews([hit(), hit({ excerpt: 'second copy' })]);
    expect(previews).toHaveLength(1);
  });

  it('collapses whitespace in long excerpts with an ellipsis', () => {
    const previews = toSearchPreviews([hit({ excerpt: `word\n${'x'.repeat(300)}` })]);
    expect(previews[0]?.detail).toHaveLength(140);
    expect(previews[0]?.detail.endsWith('…')).toBe(true);
  });
});

describe('searchNotice', () => {
  it('carries the installer hint for a missing uvx', () => {
    const notice = searchNotice({ ok: false, reason: 'uvx-missing', message: 'missing', hint: 'install hint' });
    expect(notice).toEqual({ label: '$(warning) missing', detail: 'install hint' });
  });

  it('explains the generic server-start case', () => {
    const notice = searchNotice({ ok: false, reason: 'server-start', message: 'server stopped' });
    expect(notice.detail).toContain('could not be started');
  });
});

describe('excerptDetail', () => {
  it('returns short excerpts untouched', () => {
    expect(excerptDetail('hello world')).toBe('hello world');
  });

  it('flattens newlines and only ellipsizes when truncating', () => {
    expect(excerptDetail('a\n\nb', 4)).toBe('a b');
    expect(excerptDetail('a\n\nb', 2)).toBe('a…');
  });
});

describe('findNoteForPermalink', () => {
  const note = (storeRelativePath: string): NoteFileInfo => ({
    absolutePath: `/store/${storeRelativePath}`,
    storeRelativePath,
    folder: storeRelativePath.includes('/') ? storeRelativePath.slice(0, storeRelativePath.lastIndexOf('/')) : '',
    fileName: storeRelativePath.split('/').pop() ?? storeRelativePath,
    mtimeMs: 1,
    sizeBytes: 1,
  });

  const notes = [
    note('root.md'),
    note('engineering/auth-rate-limiting.md'),
    note('engineering/deep/nested.markdown'),
  ];

  it('resolves a bare permalink against the file name', () => {
    expect(findNoteForPermalink(notes, 'auth-rate-limiting')?.storeRelativePath).toBe(
      'engineering/auth-rate-limiting.md',
    );
  });

  it('resolves a folder-qualified permalink', () => {
    expect(findNoteForPermalink(notes, 'engineering/auth-rate-limiting')?.storeRelativePath).toBe(
      'engineering/auth-rate-limiting.md',
    );
  });

  it('resolves .markdown notes', () => {
    expect(findNoteForPermalink(notes, 'nested')?.storeRelativePath).toBe('engineering/deep/nested.markdown');
  });

  it('is case-insensitive and undefined for unknown permalinks', () => {
    expect(findNoteForPermalink(notes, 'AUTH-RATE-LIMITING')).toBeTruthy();
    expect(findNoteForPermalink(notes, 'nope')).toBeUndefined();
    expect(findNoteForPermalink(notes, '')).toBeUndefined();
  });
});

describe('resolveHitPath', () => {
  it('returns the absolute note path for a hit', () => {
    const notes: NoteFileInfo[] = [
      {
        absolutePath: '/store/engineering/auth-rate-limiting.md',
        storeRelativePath: 'engineering/auth-rate-limiting.md',
        folder: 'engineering',
        fileName: 'auth-rate-limiting.md',
        mtimeMs: 1,
        sizeBytes: 1,
      },
    ];
    expect(resolveHitPath(notes, hit({ excerpt: '' }))).toBe('/store/engineering/auth-rate-limiting.md');
  });
});
