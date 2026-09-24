import net from 'node:net';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { boot, type RunningBot } from './index.js';
import type { BotConfig } from './config/config.js';
import { isLoopbackAddress } from './api/server.js';
import { FIXTURE_NOTES } from './store/fixtures.js';
import type { Note, SearchHit, VaultStatus } from './types/vault.js';

const POLL = { usePolling: true, interval: 50 } as const;

let bot: RunningBot;
let token = '';
let base = '';

function request(
  method: string,
  pathnameWithQuery: string,
  options: { token?: string; body?: unknown } = {},
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (options.token !== undefined)
    headers['authorization'] = `Bearer ${options.token}`;
  return fetch(`${base}${pathnameWithQuery}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }).then(async (response) => ({
    status: response.status,
    body: (await response.json()) as unknown,
  }));
}

async function nonLoopbackIPv4(): Promise<string | null> {
  const interfaces = os.networkInterfaces();
  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses ?? []) {
      if (address.family === 'IPv4' && !address.internal)
        return address.address;
    }
  }
  return null;
}

beforeAll(async () => {
  const storeDir = await fs.mkdtemp(
    path.join(process.cwd(), 'tmp-test-api-store'),
  );
  for (const fixture of FIXTURE_NOTES) {
    const absolute = path.join(storeDir, fixture.relativePath);
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    await fs.writeFile(absolute, fixture.content, 'utf8');
  }
  const tokenFile = path.join(
    await fs.mkdtemp(path.join(process.cwd(), 'tmp-test-api-token')),
    'api-token',
  );
  const config: BotConfig = {
    store_path: storeDir,
    api: { bind: '127.0.0.1', port: 0, token_file: tokenFile },
    slack: undefined,
    discord: undefined,
    allowlist: { slack_user_ids: [], discord_role_ids: [] },
    channels: [],
  };
  bot = await boot(config, { searchOptions: { watchOptions: POLL } });
  token = await fs.readFile(tokenFile, 'utf8');
  base = `http://127.0.0.1:${bot.port}`;
});

afterAll(async () => {
  await bot.close();
});

describe('auth negatives', () => {
  it('rejects requests with no token', async () => {
    const { status, body } = await request('GET', '/api/vault/status');
    expect(status).toBe(401);
    expect((body as { message: string }).message).toMatch(/Unauthorized/);
  });

  it('rejects requests with a wrong token', async () => {
    const { status } = await request('GET', '/api/vault/status', {
      token: 'not-the-token',
    });
    expect(status).toBe(401);
  });

  it('accepts the generated token file contents', async () => {
    const { status } = await request('GET', '/api/vault/status', { token });
    expect(status).toBe(200);
  });
});

describe('route contract', () => {
  it('GET /api/vault/status returns the VaultStatus shape', async () => {
    const { status, body } = await request('GET', '/api/vault/status', {
      token,
    });
    expect(status).toBe(200);
    const vaultStatus = body as VaultStatus;
    expect(vaultStatus.exists).toBe(true);
    expect(vaultStatus.noteCount).toBe(FIXTURE_NOTES.length);
    expect(typeof vaultStatus.vaultPath).toBe('string');
    expect(typeof vaultStatus.suggestedPath).toBe('string');
  });

  it('GET /api/notes lists notes with title, path, and tags', async () => {
    const { body } = await request('GET', '/api/notes', { token });
    const notes = body as Note[];
    expect(notes.map((note) => note.path)).toContain(
      'ops/deploy-rollback-procedure.md',
    );
    expect(
      notes.find((note) => note.path === 'ops/deploy-rollback-procedure.md')
        ?.title,
    ).toBe('Deploy rollback procedure');
  });

  it('survives the full write → read → search → delete round-trip', async () => {
    const target = 'team/incidents/roundtrip.md';
    const written = await request(
      'POST',
      `/api/note?path=${encodeURIComponent(target)}`,
      {
        token,
        body: {
          tags: ['ops'],
          body: '# Round trip\n\n- [decision] The unique-word flibbertigibbet protocol',
        },
      },
    );
    expect(written.status).toBe(200);
    const note = written.body as Note;
    expect(note.path).toBe(target);
    expect(note.title).toBe('Round trip');

    const read = await request(
      'GET',
      `/api/note?path=${encodeURIComponent(target)}`,
      { token },
    );
    expect(read.status).toBe(200);
    expect((read.body as Note).body).toContain('flibbertigibbet');

    // The watcher picks the new file up without a restart.
    await vi.waitFor(
      async () => {
        const search = await request('GET', '/api/search?q=flibbertigibbet', {
          token,
        });
        const hits = (search.body as SearchHit[]).map((hit) => hit.path);
        expect(hits).toContain(target);
      },
      { timeout: 5_000, interval: 100 },
    );
    const hit = (
      await request('GET', '/api/search?q=flibbertigibbet', { token })
    ).body as SearchHit[];
    expect(hit[0]?.snippet).toContain('flibbertigibbet');

    const removed = await request(
      'DELETE',
      `/api/note?path=${encodeURIComponent(target)}`,
      { token },
    );
    expect(removed.status).toBe(200);
    const afterDelete = await request(
      'GET',
      `/api/note?path=${encodeURIComponent(target)}`,
      { token },
    );
    expect(afterDelete.status).toBe(404);
  });

  it('GET /api/note returns 404 for a missing note', async () => {
    const { status } = await request('GET', '/api/note?path=ops/missing.md', {
      token,
    });
    expect(status).toBe(404);
  });

  it('rejects traversal attempts on every note route with 400', async () => {
    const read = await request('GET', '/api/note?path=../escape.md', { token });
    expect(read.status).toBe(400);
    const write = await request('POST', '/api/note?path=../escape.md', {
      token,
      body: { tags: [], body: 'nope' },
    });
    expect(write.status).toBe(400);
    const remove = await request('DELETE', '/api/note?path=../escape.md', {
      token,
    });
    expect(remove.status).toBe(400);
  });

  it('rejects malformed POST bodies with 400', async () => {
    const missing = await request('POST', '/api/note?path=x.md', {
      token,
      body: {},
    });
    expect(missing.status).toBe(400);
    const badTags = await request('POST', '/api/note?path=x.md', {
      token,
      body: { tags: 'ops', body: 'x' },
    });
    expect(badTags.status).toBe(400);
    const raw = await fetch(`${base}/api/note?path=x.md`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: '{not json',
    });
    expect(raw.status).toBe(400);
  });

  it('answers unimplemented routes with a typed 501', async () => {
    const { status, body } = await request(
      'GET',
      '/api/vault/some-future-route',
      { token },
    );
    expect(status).toBe(501);
    expect((body as { message: string }).message).toMatch(/not implemented/);
  });

  it('answers a missing path parameter with 400', async () => {
    const { status } = await request('GET', '/api/note', { token });
    expect(status).toBe(400);
  });
});

describe('loopback binding', () => {
  it('unit: isLoopbackAddress accepts only loopback forms', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.10')).toBe(false);
    expect(isLoopbackAddress('::ffff:192.168.1.10')).toBe(false);
    expect(isLoopbackAddress('0.0.0.0')).toBe(false);
    expect(isLoopbackAddress('')).toBe(false);
    expect(isLoopbackAddress(null)).toBe(false);
  });

  it('binds only to the configured loopback address', async () => {
    const probe = net.createConnection({ host: '127.0.0.1', port: bot.port });
    await expect(
      new Promise<void>((resolve, reject) => {
        probe.once('ready', () => {
          probe.destroy();
          resolve();
        });
        probe.once('error', reject);
      }),
    ).resolves.toBeUndefined();
  });

  it('is unreachable via any non-loopback interface of this machine', async () => {
    const externalIp = await nonLoopbackIPv4();
    if (externalIp === null) return; // no external interface in this environment
    const probe = net.createConnection({ host: externalIp, port: bot.port });
    const outcome = await new Promise<'connected' | 'refused'>((resolve) => {
      probe.once('ready', () => resolve('connected'));
      probe.once('error', () => resolve('refused'));
    });
    probe.destroy();
    // The server is bound to 127.0.0.1, so an external-interface dial must fail.
    expect(outcome).toBe('refused');
  });
});
