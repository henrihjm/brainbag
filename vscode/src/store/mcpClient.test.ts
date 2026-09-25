import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BASIC_MEMORY_COMMAND,
  BasicMemoryMcpClient,
  ServerStartFailed,
  ToolFailed,
  UvxMissing,
  filePathFromLabelLine,
  mapRecentRow,
  mapSearchHit,
  parseObservations,
  structuredFromToolResult,
  withRelations,
  type McpClientOptions,
} from './mcpClient';

const FIXTURE = path.resolve(__dirname, 'fixtures', 'mockMcpServer.mjs');

interface TestClient {
  client: BasicMemoryMcpClient;
  captureFile: string;
}

function captureFileName(): string {
  return `capture-${Math.random().toString(36).slice(2)}.jsonl`;
}

describe('BasicMemoryMcpClient', () => {
  let scratchDir: string;
  const clients: BasicMemoryMcpClient[] = [];

  function spawnClient(mode: string, options: { fixtureArgs?: string[]; clientOptions?: Partial<McpClientOptions> } = {}): TestClient {
    const captureFile = path.join(scratchDir, captureFileName());
    const client = new BasicMemoryMcpClient({
      command: process.execPath,
      args: [FIXTURE, `--mode=${mode}`, `--capture=${captureFile}`, ...(options.fixtureArgs ?? [])],
      requestTimeoutMs: 5_000,
      initializeTimeoutMs: 5_000,
      ...options.clientOptions,
    });
    clients.push(client);
    return { client, captureFile };
  }

  async function captureLines(captureFile: string): Promise<Record<string, unknown>[]> {
    const raw = await readFile(captureFile, 'utf8');
    return raw
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  beforeEach(async () => {
    scratchDir = await mkdtemp(path.join(tmpdir(), 'brainbag-mcp-'));
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.dispose();
  });

  describe('spawn configuration', () => {
    it('defaults to uvx with the mandatory --prerelease=allow flag', () => {
      const client = new BasicMemoryMcpClient();
      expect(client.command).toBe(BASIC_MEMORY_COMMAND);
      expect(client.command).toBe('uvx');
      expect(client.args).toEqual(['--prerelease=allow', 'basic-memory', 'mcp']);
    });

    it('spawns lazily — nothing runs before the first request', () => {
      const { client } = spawnClient('happy');
      expect(client.running).toBe(false);
    });
  });

  describe('initialize handshake', () => {
    it('returns the server info and memoizes the handshake', async () => {
      const { client, captureFile } = spawnClient('happy');

      const first = await client.initialize();
      expect(first).toEqual({ serverName: 'basic-memory', version: '0.23.2-test' });
      expect(client.running).toBe(true);

      // Second initialize reuses the live server — exactly one handshake.
      const second = await client.initialize();
      expect(second).toEqual(first);

      const lines = await captureLines(captureFile);
      const handshakes = lines.filter((line) => line.method === 'initialize');
      expect(handshakes).toHaveLength(1);
      const params = handshakes[0].params as Record<string, unknown>;
      expect(params.protocolVersion).toBeTypeOf('string');
      expect(params.clientInfo).toEqual({ name: 'brainbag-vscode', version: '0.1.0' });
    });

    it('runs the handshake concurrently-safe for parallel first callers', async () => {
      const { client, captureFile } = spawnClient('happy');
      const [a, b, c] = await Promise.all([
        client.searchNotes('auth'),
        client.searchNotes('auth'),
        client.searchNotes('auth'),
      ]);
      expect(a).toEqual(b);
      expect(b).toEqual(c);
      const handshakes = (await captureLines(captureFile)).filter((line) => line.method === 'initialize');
      expect(handshakes).toHaveLength(1);
    });
  });

  describe('searchNotes', () => {
    it('maps search_notes results to SearchHit', async () => {
      const { client } = spawnClient('happy');

      const hits = await client.searchNotes('rate limiting');
      expect(hits).toHaveLength(1);
      expect(hits[0]).toEqual({
        permalink: 'auth-rate-limiting',
        title: 'Auth rate limiting',
        excerpt:
          'We rate limit login attempts.\n- [decision] Token bucket over fixed window\n- [tech] Redis-backed counters\n- plain line, not an observation',
        folder: 'engineering',
        observations: ['- [decision] Token bucket over fixed window', '- [tech] Redis-backed counters'],
      });
    });

    it('sends page_size when a limit is given', async () => {
      const { client, captureFile } = spawnClient('happy');

      await client.searchNotes('auth', 3);

      const call = (await captureLines(captureFile)).find((line) => line.method === 'tools/call');
      const params = call?.params as Record<string, unknown>;
      expect(params.name).toBe('search_notes');
      expect((params.arguments as Record<string, unknown>).page_size).toBe(3);
      expect((params.arguments as Record<string, unknown>).query).toBe('auth');
      // The Markdown digest the server emits by default cannot be mapped — JSON is required.
      expect((params.arguments as Record<string, unknown>).output_format).toBe('json');
    });
  });

  describe('recentActivity', () => {
    it('maps recent_activity rows to {permalink, title, at}', async () => {
      const { client } = spawnClient('happy');

      const rows = await client.recentActivity(5);
      expect(rows).toEqual([
        { permalink: 'auth-rate-limiting', title: 'Auth rate limiting', at: '2026-09-01T10:00:00Z' },
        { permalink: 'store-conventions', title: 'Store conventions', at: '2026-08-30T08:00:00Z' },
      ]);
    });
  });

  describe('writeNote', () => {
    it('sends title/directory/content and returns permalink + path', async () => {
      const { client, captureFile } = spawnClient('happy');

      const result = await client.writeNote({
        title: 'Auth decisions',
        folder: 'engineering',
        content: '# Auth decisions\n\n- [decision] Token bucket',
      });
      expect(result.permalink).toBe('auth-decisions');
      expect(result.path).toBe('engineering/auth-decisions.md');

      const call = (await captureLines(captureFile)).find(
        (line) => (line.params as { name?: string } | undefined)?.name === 'write_note',
      );
      const args = (call?.params as { arguments: Record<string, unknown> }).arguments;
      expect(args.title).toBe('Auth decisions');
      expect(args.directory).toBe('engineering');
      expect(args.output_format).toBe('json');
      expect(args.content).toBe('# Auth decisions\n\n- [decision] Token bucket');
    });

    it('defaults directory to the project root when no folder is given', async () => {
      const { client, captureFile } = spawnClient('happy');

      const result = await client.writeNote({ title: 'Scratch', content: 'body' });
      expect(result.path).toBe('scratch.md');

      const args = (
        (await captureLines(captureFile)).find(
          (line) => (line.params as { name?: string } | undefined)?.name === 'write_note',
        )?.params as { arguments: Record<string, unknown> }
      ).arguments;
      expect(args.directory).toBe('');
    });

    it('appends relates_to lines for the given targets', async () => {
      const { client, captureFile } = spawnClient('happy');

      await client.writeNote({
        title: 'Auth decisions',
        content: 'body',
        relatesTo: ['auth-rate-limiting'],
      });

      const args = (
        (await captureLines(captureFile)).find(
          (line) => (line.params as { name?: string } | undefined)?.name === 'write_note',
        )?.params as { arguments: Record<string, unknown> }
      ).arguments;
      expect(args.content).toBe('body\n- relates_to [[auth-rate-limiting]]\n');
    });

    it('returns the existing note (action conflict) instead of throwing on a duplicate title', async () => {
      // Real-server shape: FastMCP-wrapped {action:"conflict", error,
      // permalink:"insights/…"} — the permalink identifies the note to append to.
      const { client } = spawnClient('write-conflict');

      const result = await client.writeNote({ title: 'Auth backoff policy', folder: 'insights', content: 'body' });
      expect(result).toMatchObject({ permalink: 'insights/auth-backoff-policy', action: 'conflict' });
    });

    it('still fails when the server errors without a usable permalink', async () => {
      const { client } = spawnClient('write-error');

      await expect(client.writeNote({ title: 'Broken', content: 'body' })).rejects.toThrow(
        /write_note failed: WRITE_REJECTED/,
      );
    });
  });

  describe('editNote', () => {
    it('appends to the existing note and returns its path', async () => {
      const { client, captureFile } = spawnClient('happy');

      const result = await client.editNote('auth-rate-limiting', '## Update\n\nNew capture.');
      expect(result.path).toBe('engineering/auth-rate-limiting.md');

      const args = (
        (await captureLines(captureFile)).find(
          (line) => (line.params as { name?: string } | undefined)?.name === 'edit_note',
        )?.params as { arguments: Record<string, unknown> }
      ).arguments;
      expect(args.identifier).toBe('auth-rate-limiting');
      expect(args.operation).toBe('append');
      expect(args.content).toBe('## Update\n\nNew capture.');
    });

    it('parses the file path from the Markdown digest the real server emits (spaces included)', async () => {
      const { client } = spawnClient('edit-digest');

      const result = await client.editNote('auth-rate-limiting', 'appended');
      expect(result.path).toBe('insights/Auth backoff policy.md');
    });
  });

  describe('typed error family', () => {
    it('rejects with ToolFailed when the server returns a JSON-RPC error', async () => {
      const { client } = spawnClient('tool-error');
      await expect(client.searchNotes('anything')).rejects.toThrow(ToolFailed);
      await expect(client.searchNotes('anything')).rejects.toThrow(/tool boom: search_notes/);
    });

    it('rejects with ToolFailed when the tool result carries isError', async () => {
      const { client } = spawnClient('tool-is-error');
      await expect(client.writeNote({ title: 'Duplicate', content: 'x' })).rejects.toThrow(/already exists/);
    });

    it('rejects with ServerStartFailed when the server dies before answering the handshake', async () => {
      const { client } = spawnClient('exit-immediately');
      await expect(client.initialize()).rejects.toThrow(ServerStartFailed);
    });

    it('rejects with ServerStartFailed when the server dies mid-request', async () => {
      const { client } = spawnClient('exit-midrequest');
      await expect(client.searchNotes('anything')).rejects.toThrow(ServerStartFailed);
    });

    it('rejects with UvxMissing (and the install hint) when the launcher is absent', async () => {
      const { client } = spawnClient('happy', {
        clientOptions: {
          // PATH manipulation: an unusable PATH cannot resolve uvx.
          command: 'uvx',
          args: ['--version'],
          env: { ...process.env, PATH: '/nonexistent-brainbag-test' },
        },
      });

      const error = await client.initialize().then(
        () => null,
        (err: unknown) => err,
      );
      expect(error).toBeInstanceOf(UvxMissing);
      expect(error).toMatchObject({ kind: 'UvxMissing', hint: expect.stringContaining('astral.sh/uv') });
    });

    it('rejects with ToolFailed when a request exceeds its timeout', async () => {
      // slow mode delays every response by 2s; the 150ms request timeout fires first.
      const { client } = spawnClient('slow', {
        fixtureArgs: ['--delay=2000'],
        clientOptions: { requestTimeoutMs: 150 },
      });
      await expect(client.searchNotes('anything')).rejects.toThrow(ToolFailed);
      await expect(client.searchNotes('anything')).rejects.toThrow(/timed out/);
    });
  });

  describe('crash restart', () => {
    it('respawns the server after a crash between requests', async () => {
      const { client, captureFile } = spawnClient('exit-after-first-tool');

      const first = await client.searchNotes('first');
      expect(first).toHaveLength(1);

      // Wait for the child to actually exit so the restart below is deterministic.
      await vi.waitFor(() => expect(client.running).toBe(false));

      const second = await client.searchNotes('second');
      expect(second).toHaveLength(1);

      const lines = await captureLines(captureFile);
      expect(lines.filter((line) => line.method === 'initialize')).toHaveLength(2);
      expect(lines.filter((line) => (line.params as { name?: string } | undefined)?.name === 'search_notes')).toHaveLength(2);
    });
  });

  describe('dispose', () => {
    it('kills the server process', async () => {
      const { client } = spawnClient('happy');
      await client.initialize();
      expect(client.running).toBe(true);

      client.dispose();
      expect(client.running).toBe(false);
    });
  });
});

describe('pure mapping helpers', () => {
  it('mapSearchHit derives the folder from the file path and tolerates missing fields', () => {
    expect(
      mapSearchHit({
        title: 'Deep note',
        file_path: 'a/b/deep-note.md',
        permalink: 'deep-note',
        content: '- [idea] something',
      }),
    ).toEqual({
      permalink: 'deep-note',
      title: 'Deep note',
      excerpt: '- [idea] something',
      folder: 'a/b',
      observations: ['- [idea] something'],
    });
    expect(mapSearchHit(null)).toEqual({ permalink: '', title: '', excerpt: '', folder: '', observations: [] });
  });

  it('parseObservations keeps only `- [category]` lines', () => {
    expect(
      parseObservations('# Title\n\n- [decision] Use X\nplain bullet\n- [tech] Use Y\n'),
    ).toEqual(['- [decision] Use X', '- [tech] Use Y']);
  });

  it('withRelations appends relation lines and leaves plain content alone', () => {
    expect(withRelations('body', [])).toBe('body');
    expect(withRelations('body', undefined)).toBe('body');
    expect(withRelations('body\n', ['a', 'b'])).toBe('body\n- relates_to [[a]]\n- relates_to [[b]]\n');
  });

  it('mapRecentRow tolerates partial rows', () => {
    expect(mapRecentRow({ title: 'T', permalink: 'p', updated_at: '2026-01-01T00:00:00Z' })).toEqual({
      permalink: 'p',
      title: 'T',
      at: '2026-01-01T00:00:00Z',
    });
    expect(mapRecentRow('junk')).toEqual({ permalink: '', title: '', at: '' });
  });

  it('structuredFromToolResult unwraps the FastMCP wrap_result envelope', () => {
    expect(structuredFromToolResult({ structuredContent: { result: { permalink: 'p' } }, content: [] })).toEqual({
      permalink: 'p',
    });
    // An unwrapped payload (older servers, hand-rolled fixtures) still parses.
    expect(structuredFromToolResult({ structuredContent: { permalink: 'p' }, content: [] })).toEqual({ permalink: 'p' });
  });

  it('filePathFromLabelLine reads full paths with spaces', () => {
    expect(filePathFromLabelLine('# Edited\nfile_path: insights/Auth backoff policy.md\npermalink: main/x')).toBe(
      'insights/Auth backoff policy.md',
    );
    expect(filePathFromLabelLine('no labeled path here')).toBeNull();
  });
});
