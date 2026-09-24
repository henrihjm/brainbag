import { describe, expect, it, vi } from 'vitest';
import { createNote, health, isLoopbackHost, searchNotes } from '../lib/api-client';
import type { ApiClientConfig } from '../lib/api-client';

const CONFIG: ApiClientConfig = {
  baseUrl: 'http://127.0.0.1:7741',
  token: 'tok',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('createNote', () => {
  it('POSTs bearer-authenticated JSON to /v1/notes and parses the result', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      json(
        { action: 'created', permalink: 'web/pagerank', filePath: '/vault/web/pagerank.md' },
        201,
      ),
    );

    const result = await createNote(
      { ...CONFIG, fetchImpl },
      { kind: 'page', sourceUrl: 'https://example.test/a', sourceTitle: 'A' },
    );

    expect(result).toEqual({
      ok: true,
      data: { action: 'created', permalink: 'web/pagerank', filePath: '/vault/web/pagerank.md' },
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:7741/v1/notes');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toMatchObject({ kind: 'page' });
  });

  it('maps a 401 to unauthorized', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: 'nope' }, 401));
    const result = await createNote(
      { ...CONFIG, fetchImpl },
      { kind: 'page', sourceUrl: 'https://example.test/a', sourceTitle: 'A' },
    );
    expect(result).toEqual({ ok: false, failure: { kind: 'unauthorized' } });
  });

  it('maps a 500 to serverError with the status', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({}, 500));
    const result = await createNote(
      { ...CONFIG, fetchImpl },
      { kind: 'page', sourceUrl: 'https://example.test/a', sourceTitle: 'A' },
    );
    expect(result).toEqual({ ok: false, failure: { kind: 'serverError', status: 500 } });
  });

  it('maps a network failure to unreachable', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const result = await createNote(
      { ...CONFIG, fetchImpl },
      { kind: 'page', sourceUrl: 'https://example.test/a', sourceTitle: 'A' },
    );
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'unreachable', baseUrl: 'http://127.0.0.1:7741' },
    });
  });

  it('refuses a non-loopback baseUrl without calling fetch', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('must not be called'));
    const result = await createNote(
      { baseUrl: 'https://evil.example', token: 'tok', fetchImpl },
      { kind: 'page', sourceUrl: 'https://example.test/a', sourceTitle: 'A' },
    );
    expect(result).toEqual({
      ok: false,
      failure: { kind: 'refusedNonLoopback', baseUrl: 'https://evil.example' },
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('health', () => {
  it('GETs /v1/health with no Authorization header', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(json({ status: 'ok', vaultPath: '/vault', version: '0.1.0' }));

    const result = await health({ ...CONFIG, fetchImpl });

    expect(result).toEqual({
      ok: true,
      data: { status: 'ok', vaultPath: '/vault', version: '0.1.0' },
    });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:7741/v1/health');
    expect(init.headers).not.toHaveProperty('Authorization');
  });
});

describe('searchNotes', () => {
  it('encodes query and limit into /v1/notes', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json([]));

    const result = await searchNotes({ ...CONFIG, fetchImpl }, 'local first', 5);

    expect(result).toEqual({ ok: true, data: [] });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:7741/v1/notes?q=local+first&limit=5');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });
});

describe('isLoopbackHost', () => {
  it.each([
    ['http://127.0.0.1:7741', true],
    ['http://localhost:7741', true],
    ['http://[::1]:7741', true],
    ['https://example.com', false],
    ['http://0.0.0.0:7741', false],
    ['not a url', false],
  ])('%s → %j', (baseUrl, expected) => {
    expect(isLoopbackHost(baseUrl)).toBe(expected);
  });
});
