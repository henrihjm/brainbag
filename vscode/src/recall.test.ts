import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ServerStartFailed, ToolFailed, UvxMissing, type McpClient } from './store/mcpClient';
import { StorePathError, StorePaths } from './store/storePaths';
import {
  CAPTURE_PROMPT,
  OPEN_NOTE_PROMPT,
  TOP_HITS_LIMIT,
  WIRING_HINT,
  buildCaptureAnnouncement,
  buildOpenMissDigest,
  buildOpenNoHitDigest,
  buildRecentDigest,
  buildSearchDigest,
  buildUsageDigest,
  categoriesIn,
  describeStoreError,
  excerptForQuote,
  parseRecallRequest,
  plainText,
  recentRecall,
  resolveHitPaths,
  searchRecall,
  wikilinksIn,
  type RecallDeps,
} from './recall';

const RATE_LIMITING_HIT = {
  permalink: 'auth-rate-limiting',
  title: 'Auth rate limiting',
  excerpt:
    'We rate limit login attempts.\n- [decision] Token bucket over fixed window\n- [tech] Redis-backed counters\n- relates_to [[session-throttling]]',
  folder: 'engineering',
  observations: ['- [decision] Token bucket over fixed window', '- [tech] Redis-backed counters'],
};

function fakeDeps(client: Partial<McpClient>, storeDir?: string): RecallDeps {
  const full: McpClient = {
    initialize: vi.fn(async () => ({ serverName: 'basic-memory', version: '0' })),
    searchNotes: vi.fn(async () => []),
    recentActivity: vi.fn(async () => []),
    writeNote: vi.fn(async () => ({ permalink: '', path: '' })),
    editNote: vi.fn(async () => ({ path: '' })),
    dispose: vi.fn(),
    ...client,
  };
  return {
    client: () => full,
    storePaths: () => new StorePaths({ settingValue: storeDir ?? '/nonexistent-store' }),
  };
}

describe('parseRecallRequest', () => {
  it('treats a bare prompt as a search', () => {
    expect(parseRecallRequest('auth rate limiting')).toEqual({ kind: 'search', query: 'auth rate limiting' });
  });

  it('maps empty prompts to the usage digest', () => {
    expect(parseRecallRequest('')).toEqual({ kind: 'usage', query: '' });
    expect(parseRecallRequest('   ')).toEqual({ kind: 'usage', query: '' });
  });

  it('maps the declared slash commands', () => {
    expect(parseRecallRequest('rate limiting', 'search')).toEqual({ kind: 'search', query: 'rate limiting' });
    expect(parseRecallRequest('', 'recent')).toEqual({ kind: 'recent', query: '' });
    expect(parseRecallRequest('', 'capture')).toEqual({ kind: 'capture', query: '' });
  });

  it('maps /search with no text to usage', () => {
    expect(parseRecallRequest('', 'search')).toEqual({ kind: 'usage', query: '' });
  });

  it('strips a literally repeated command word from the prompt', () => {
    expect(parseRecallRequest('search rate limiting', 'search')).toEqual({ kind: 'search', query: 'rate limiting' });
  });

  it('recognizes the followup prompts verbatim', () => {
    expect(parseRecallRequest(OPEN_NOTE_PROMPT)).toEqual({ kind: 'open', query: '' });
    expect(parseRecallRequest('  Open Note  ')).toEqual({ kind: 'open', query: '' });
    expect(parseRecallRequest(CAPTURE_PROMPT)).toEqual({ kind: 'capture', query: '' });
  });

  it('searches for anything that merely mentions the followup phrases', () => {
    expect(parseRecallRequest('how do I open notes in the tree?')).toEqual({
      kind: 'search',
      query: 'how do I open notes in the tree?',
    });
  });
});

describe('digest builders', () => {
  it('renders title, permalink, excerpt, categories, and wikilinks per hit', () => {
    const digest = buildSearchDigest('rate limiting', [RATE_LIMITING_HIT]);

    const body = digest.markdown.join('\n');
    expect(body).toContain('Found 1 note matching **rate limiting**');
    expect(body).toContain('### Auth rate limiting');
    expect(body).toContain('`engineering/auth-rate-limiting` · decision · tech');
    expect(body).toContain('> We rate limit login attempts.');
    expect(body).toContain('Links: [[session-throttling]]');
  });

  it('renders plural counts and root-level permalinks without a folder', () => {
    const hit = { ...RATE_LIMITING_HIT, folder: '', title: '' };
    const digest = buildSearchDigest('q', [hit, hit]);

    const body = digest.markdown.join('\n');
    expect(body).toContain('Found 2 notes matching **q**');
    expect(body).toContain('`auth-rate-limiting`');
    expect(body).toContain('### auth-rate-limiting'); // title falls back to permalink
  });

  it('displays the store-relative stem for live project-prefixed permalinks', () => {
    const digest = buildSearchDigest('rate limiting', [
      { ...RATE_LIMITING_HIT, permalink: 'main/engineering/auth-rate-limiting' },
    ]);

    const body = digest.markdown.join('\n');
    expect(body).toContain('`engineering/auth-rate-limiting`');
    expect(body).not.toContain('main/engineering/auth-rate-limiting');
  });

  it('omits the categories suffix and links line when a hit has neither', () => {
    const hit = { permalink: 'p', title: 'T', excerpt: 'plain text', folder: '', observations: [] };
    const body = buildSearchDigest('q', [hit]).markdown.join('\n');

    expect(body).toContain('`p`');
    expect(body).not.toContain('·');
    expect(body).not.toContain('Links:');
  });

  it('caps the excerpt to the first non-empty line', () => {
    expect(excerptForQuote('first line\nsecond line')).toBe('first line');
    const long = 'x'.repeat(250);
    expect(excerptForQuote(long)).toHaveLength(201); // 200 + ellipsis
    expect(excerptForQuote(long).endsWith('…')).toBe(true);
  });

  it('extracts deduplicated wikilinks, excluding the note itself', () => {
    expect(wikilinksIn('a [[Alpha]] b [[alpha]] c [[Beta]] d [[Alpha]]', 'alpha')).toEqual(['Beta']);
    expect(wikilinksIn('no links here')).toEqual([]);
  });

  it('extracts unique category tokens in order', () => {
    expect(categoriesIn(['- [decision] one', '- [tech] two', '- [decision] three'])).toEqual(['decision', 'tech']);
    expect(categoriesIn([])).toEqual([]);
  });

  it('renders a calm empty state for search', () => {
    const digest = buildSearchDigest('quantum', []);
    expect(digest.markdown[0]).toContain('No notes matched **quantum**');
    expect(digest.hits).toEqual([]);
  });

  it('renders numbered recent rows with dates', () => {
    const digest = buildRecentDigest([
      { permalink: 'auth-rate-limiting', title: 'Auth rate limiting', at: '2026-09-01T10:00:00Z' },
      { permalink: 'store-conventions', title: 'Store conventions', at: '2026-08-30T08:00:00Z' },
    ]);
    const body = digest.markdown.join('\n');
    expect(body).toContain('Recently updated in your store:');
    expect(body).toContain('1. **Auth rate limiting** — `auth-rate-limiting` · 2026-09-01');
    expect(body).toContain('2. **Store conventions** — `store-conventions` · 2026-08-30');
    expect(digest.hits).toHaveLength(2); // pseudo-hits keep references aligned
  });

  it('renders a calm empty state for recent', () => {
    expect(buildRecentDigest([]).markdown[0]).toContain('Nothing in the store yet');
  });

  it('the small digests are single-chunk copy', () => {
    expect(buildUsageDigest().markdown[0]).toContain('/search <query>');
    expect(buildCaptureAnnouncement().markdown[0]).toContain('Capturing your selection');
    expect(buildOpenNoHitDigest().markdown[0]).toContain('Search first');
    expect(buildOpenMissDigest('gone-note').markdown[0]).toContain('`gone-note`');
  });
});

describe('describeStoreError', () => {
  it('carries the install hint for a missing uvx', () => {
    const copy = describeStoreError(new UvxMissing());
    expect(copy).toContain("can't reach the knowledge store");
    expect(copy).toContain('astral.sh/uv');
    expect(copy).toContain('**Brainbag: Wire Workspace to Store**');
  });

  it('carries the wiring hint for server and tool failures', () => {
    expect(describeStoreError(new ServerStartFailed('crashed'))).toContain(WIRING_HINT);
    expect(describeStoreError(new ToolFailed('boom'))).toContain('store request failed');
  });

  it('points at the storePath setting for store-path problems', () => {
    const copy = describeStoreError(new StorePathError('NOT_ABSOLUTE', 'not absolute'));
    expect(copy).toContain('`brainbag.storePath`');
    expect(copy).toContain('not absolute');
  });

  it('degrades unknown errors to a message without a stack trace', () => {
    const err = new Error('boom');
    err.stack = 'Error: boom\n    at sneaky (frame.js:1:1)';
    const copy = describeStoreError(err);
    expect(copy).toContain('unexpected error');
    expect(copy).toContain('boom'); // the message survives for debugging
    expect(copy).not.toContain('sneaky'); // but never the stack
  });

  it('plainText strips markdown for window surfaces', () => {
    expect(plainText('Run **Brainbag: Wire Workspace** — checks `uvx`.')).toBe(
      'Run Brainbag: Wire Workspace — checks uvx.',
    );
  });
});

describe('reference resolution', () => {
  let storeDir: string;

  beforeEach(async () => {
    storeDir = await mkdtemp(path.join(tmpdir(), 'brainbag-recall-'));
    await mkdir(path.join(storeDir, 'engineering'), { recursive: true });
    await writeFile(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'), 'note');
    await writeFile(path.join(storeDir, 'store-conventions.md'), 'note');
    await writeFile(path.join(storeDir, 'legacy.markdown'), 'note');
  });

  it('resolves hits through the store index, folder-scoped first', async () => {
    const paths = await resolveHitPaths(new StorePaths({ settingValue: storeDir }), [
      RATE_LIMITING_HIT,
      { permalink: 'store-conventions', title: 'S', excerpt: '', folder: '', observations: [] },
      { permalink: 'legacy', title: 'L', excerpt: '', folder: '', observations: [] },
      { permalink: 'missing-note', title: 'M', excerpt: '', folder: '', observations: [] },
    ]);
    expect(paths[0]).toBe(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'));
    expect(paths[1]).toBe(path.join(storeDir, 'store-conventions.md'));
    expect(paths[2]).toBe(path.join(storeDir, 'legacy.markdown'));
    expect(paths[3]).toBeNull();
  });

  it('resolves recent_activity rows by permalink stem when no folder is given', async () => {
    const paths = await resolveHitPaths(new StorePaths({ settingValue: storeDir }), [
      { ...RATE_LIMITING_HIT, folder: '' },
    ]);
    // recent_activity carries no folder — the stem fallback finds the note
    // wherever it lives in the store.
    expect(paths).toEqual([path.join(storeDir, 'engineering', 'auth-rate-limiting.md')]);
  });

  it('resolves the live project-prefixed permalink shape', async () => {
    // 0.23.2 search_notes returns permalinks prefixed with the project name
    // ("main/engineering/auth-rate-limiting") — folder + stem still finds the file.
    const paths = await resolveHitPaths(new StorePaths({ settingValue: storeDir }), [
      { ...RATE_LIMITING_HIT, permalink: 'main/engineering/auth-rate-limiting' },
      { ...RATE_LIMITING_HIT, permalink: 'main/store-conventions', folder: '' },
    ]);
    expect(paths[0]).toBe(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'));
    expect(paths[1]).toBe(path.join(storeDir, 'store-conventions.md'));
  });

  it('propagates a broken store path instead of silently dropping references', async () => {
    await expect(
      resolveHitPaths(new StorePaths({ settingValue: path.join(storeDir, 'nope') }), [RATE_LIMITING_HIT]),
    ).rejects.toThrow(StorePathError);
  });
});

describe('the engine', () => {
  let storeDir: string;
  beforeEach(async () => {
    storeDir = await mkdtemp(path.join(tmpdir(), 'brainbag-recall-'));
    await mkdir(path.join(storeDir, 'engineering'), { recursive: true });
    await writeFile(path.join(storeDir, 'engineering', 'auth-rate-limiting.md'), 'note');
  });

  it('searchRecall calls search_notes with the hit limit and resolves references', async () => {
    const searchNotes = vi.fn(async () => [RATE_LIMITING_HIT]);
    const digest = await searchRecall(fakeDeps({ searchNotes }, storeDir), 'rate limiting');

    expect(searchNotes).toHaveBeenCalledWith('rate limiting', TOP_HITS_LIMIT);
    expect(digest.hits).toHaveLength(1);
    expect(digest.hitPaths).toEqual([path.join(storeDir, 'engineering', 'auth-rate-limiting.md')]);
    expect(digest.markdown.join('\n')).toContain('### Auth rate limiting');
  });

  it('recentRecall maps recent_activity and resolves its references', async () => {
    const recentActivity = vi.fn(async () => [
      { permalink: 'auth-rate-limiting', title: 'Auth rate limiting', at: '2026-09-01T10:00:00Z' },
    ]);
    const digest = await recentRecall(fakeDeps({ recentActivity }, storeDir));

    expect(recentActivity).toHaveBeenCalledWith(TOP_HITS_LIMIT);
    expect(digest.hitPaths).toEqual([path.join(storeDir, 'engineering', 'auth-rate-limiting.md')]);
  });

  it('errors propagate from the client to the handler unchanged', async () => {
    const searchNotes = vi.fn(async () => {
      throw new ToolFailed('boom');
    });
    await expect(searchRecall(fakeDeps({ searchNotes }, storeDir), 'q')).rejects.toThrow(ToolFailed);
  });
});

describe('digest chunking', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the intro and hit bodies as separate streamable chunks', () => {
    const digest = buildSearchDigest('q', [RATE_LIMITING_HIT]);
    expect(digest.markdown).toHaveLength(2);
    expect(digest.markdown[0]).toMatch(/^Found 1 note/);
    expect(digest.markdown[1]?.trimStart()).toMatch(/^### /);
  });
});
