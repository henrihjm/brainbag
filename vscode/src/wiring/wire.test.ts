import { describe, expect, it } from 'vitest';
import { UvxMissing } from '../store/mcpClient';
import { BASIC_MEMORY_SERVER_ENTRY, renderSummary, runWiring } from './wire';
import type { WiringIo } from './wire';

const INSTALLER_HINT = 'curl -LsSf https://astral.sh/uv/install.sh | sh';
const WORKSPACE_FILE = '/ws/.vscode/mcp.json';
const USER_FILE = '/home/henri/.config/Code/User/settings.json';

interface TestIo {
  io: WiringIo;
  seed(path: string, content: string): void;
  written: { path: string; content: string }[];
}

function makeIo(
  overrides: { uvxOnPath?: boolean; initializeServer?: WiringIo['initializeServer'] } = {},
): TestIo {
  const files = new Map<string, string>();
  const written: { path: string; content: string }[] = [];
  const io: WiringIo = {
    pathExists: async (path) => files.has(path),
    readFile: async (path) => {
      const hit = files.get(path);
      if (hit === undefined) throw new Error(`ENOENT: ${path}`);
      return hit;
    },
    writeFile: async (path, content) => {
      written.push({ path, content });
      files.set(path, content);
    },
    mkdirp: async () => undefined,
    uvxOnPath: async () => overrides.uvxOnPath ?? true,
    initializeServer:
      overrides.initializeServer ?? (async () => ({ serverName: 'basic-memory', version: '0.23.2' })),
  };
  return {
    io,
    seed: (path, content) => {
      files.set(path, content);
    },
    written,
  };
}

function workspaceRun(t: TestIo) {
  return runWiring(t.io, { scope: 'workspace', file: WORKSPACE_FILE });
}

describe('runWiring — workspace scope', () => {
  it('creates mcp.json, passes all checks, and reports the created file', async () => {
    const t = makeIo();
    const outcome = await workspaceRun(t);

    expect(outcome.fileChanged).toBe(true);
    expect(outcome.checks.map((c) => [c.label, c.state])).toEqual([
      ['.vscode/mcp.json', 'ok'],
      ['uvx', 'ok'],
      ['basic-memory server', 'ok'],
    ]);
    expect(t.written).toHaveLength(1);
    expect(t.written[0].path).toBe(WORKSPACE_FILE);

    const written = t.written[0].content;
    expect(written).toContain('--prerelease=allow');
    expect(JSON.parse(written)).toEqual({
      servers: { 'basic-memory': { ...BASIC_MEMORY_SERVER_ENTRY } },
    });
    expect(outcome.checks[0].detail).toContain('created');
  });

  it('is a byte-for-byte no-op on the second run', async () => {
    const t = makeIo();
    await workspaceRun(t);
    const afterFirst = t.written[0].content;

    t.written.length = 0;
    const second = await workspaceRun(t);

    expect(second.fileChanged).toBe(false);
    expect(t.written, 'no second write at all').toHaveLength(0);
    expect(second.checks[0].state).toBe('ok');
    expect(second.checks[0].detail).toContain('no change');

    // And the untouched file still equals what run one produced.
    const reread = await t.io.readFile(WORKSPACE_FILE);
    expect(reread).toBe(afterFirst);
  });

  it('reports a missing uvx with the installer hint and skips the handshake (warn, not crash)', async () => {
    const t = makeIo({ uvxOnPath: false });
    const outcome = await workspaceRun(t);

    const uvxCheck = outcome.checks.find((c) => c.label === 'uvx');
    expect(uvxCheck?.state).toBe('fail');
    expect(uvxCheck?.detail).toContain(INSTALLER_HINT);

    const serverCheck = outcome.checks.find((c) => c.label === 'basic-memory server');
    expect(serverCheck?.state).toBe('warn');
    expect(serverCheck?.detail).toContain('not checked');

    // The file write is still attempted — a missing uvx must not block wiring.
    expect(outcome.fileChanged).toBe(true);
  });

  it('surfaces a typed handshake failure as a check line, not an exception', async () => {
    const t = makeIo({
      initializeServer: async () => {
        throw new UvxMissing();
      },
    });
    const outcome = await workspaceRun(t);

    const serverCheck = outcome.checks.find((c) => c.label === 'basic-memory server');
    expect(serverCheck?.state).toBe('fail');
    expect(serverCheck?.detail).toContain(INSTALLER_HINT);
  });

  it('leaves a malformed mcp.json untouched and reports the parse failure as the file check', async () => {
    const t = makeIo();
    t.seed(WORKSPACE_FILE, '{ "servers": oops');
    const outcome = await workspaceRun(t);

    expect(outcome.fileChanged).toBe(false);
    expect(t.written).toHaveLength(0);
    const fileCheck = outcome.checks.find((c) => c.label === '.vscode/mcp.json');
    expect(fileCheck?.state).toBe('fail');
    expect(fileCheck?.detail).toContain('could not parse');
    // Environment checks still run — the summary stays complete.
    expect(outcome.checks).toHaveLength(3);
  });

  it('reports a conflict (existing block with different settings) without writing', async () => {
    const t = makeIo();
    t.seed(
      WORKSPACE_FILE,
      `{
  "servers": {
    "basic-memory": {
      "command": "uvx",
      "args": ["basic-memory", "mcp"]
    }
  }
}`,
    );
    const outcome = await workspaceRun(t);

    expect(outcome.fileChanged).toBe(false);
    expect(t.written).toHaveLength(0);
    const fileCheck = outcome.checks.find((c) => c.label === '.vscode/mcp.json');
    expect(fileCheck?.state).toBe('fail');
    expect(fileCheck?.detail).toContain('different settings');
  });
});

describe('runWiring — user scope', () => {
  it('merges into settings.json under mcp.servers', async () => {
    const t = makeIo();
    const outcome = await runWiring(t.io, { scope: 'user', file: USER_FILE });

    expect(outcome.fileChanged).toBe(true);
    const written = t.written[0];
    expect(written.path).toBe(USER_FILE);
    const parsed = JSON.parse(written.content) as { mcp: { servers: Record<string, unknown> } };
    expect(parsed.mcp.servers['basic-memory']).toEqual({ ...BASIC_MEMORY_SERVER_ENTRY });
    expect(outcome.checks[0].label).toBe('User settings.json');

    // Idempotent in user scope too.
    t.written.length = 0;
    const second = await runWiring(t.io, { scope: 'user', file: USER_FILE });
    expect(second.fileChanged).toBe(false);
    expect(t.written).toHaveLength(0);
  });
});

describe('renderSummary', () => {
  it('renders one line per check under a scope header', () => {
    const text = renderSummary({
      scope: 'workspace',
      file: WORKSPACE_FILE,
      fileChanged: true,
      checks: [
        { label: '.vscode/mcp.json', state: 'ok', detail: 'created with the basic-memory server block' },
        { label: 'uvx', state: 'fail', detail: 'not on PATH' },
        { label: 'basic-memory server', state: 'warn', detail: 'not checked' },
      ],
    });
    const lines = text.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('workspace');
    expect(lines[0]).toContain(WORKSPACE_FILE);
    expect(lines[1]).toMatch(/^✓/);
    expect(lines[2]).toMatch(/^✗/);
    expect(lines[3]).toMatch(/^⚠ basic-memory server: not checked$/);
  });
});
