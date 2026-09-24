/**
 * The wiring orchestrator: resolves the target mcp.json, merges the
 * basic-memory server block, and verifies the environment — one summary line
 * per check. Pure module — every effect flows through `WiringIo`, so the whole
 * flow unit-tests without VS Code.
 */

import { UVX_INSTALL_HINT, UvxMissing, ServerStartFailed, ToolFailed } from '../store/mcpClient';
import { mergeJsoncValue } from './mcpJsonc';

/** `'workspace'` → `.vscode/mcp.json`; `'user'` → the user's settings.json. */
export type WireScope = 'workspace' | 'user';

export interface WiringTarget {
  scope: WireScope;
  /** Absolute file path to merge into. */
  file: string;
}

export interface ServerInfoLike {
  serverName: string;
  version: string;
}

/** Effects the orchestrator needs; the VS Code glue provides the real ones. */
export interface WiringIo {
  pathExists(path: string): Promise<boolean>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  mkdirp(path: string): Promise<void>;
  /** True when `uvx` launches successfully (probed with `uvx --version`). */
  uvxOnPath(): Promise<boolean>;
  initializeServer(): Promise<ServerInfoLike>;
}

export type CheckState = 'ok' | 'warn' | 'fail';

export interface WiringCheck {
  label: string;
  state: CheckState;
  detail: string;
}

export interface WiringOutcome {
  scope: WireScope;
  file: string;
  checks: WiringCheck[];
  /** True when the merge wrote the file (created or updated). */
  fileChanged: boolean;
}

/**
 * The exact server block from the repo's `configs/vscode.md` — `uvx` with the
 * mandatory `--prerelease=allow` flag (load-bearing: FastMCP pre-release
 * dependencies), verbatim.
 */
export const BASIC_MEMORY_SERVER_ENTRY = {
  command: 'uvx',
  args: ['--prerelease=allow', 'basic-memory', 'mcp'],
} as const;

/**
 * Where the server entry lives in each target format. Workspace
 * `.vscode/mcp.json` defines servers in a top-level `servers` object (the VS
 * Code format); user-level MCP configuration rides in the user settings.json
 * under the `mcp` key — the shape `configs/vscode.md` documents for User
 * Settings (JSON).
 */
export const WORKSPACE_MCP_PATH = ['servers', 'basic-memory'] as const;
export const USER_MCP_PATH = ['mcp', 'servers', 'basic-memory'] as const;

function mcpPath(scope: WireScope): string[] {
  return scope === 'user' ? [...USER_MCP_PATH] : [...WORKSPACE_MCP_PATH];
}

function fileLabel(scope: WireScope): string {
  return scope === 'user' ? 'User settings.json' : '.vscode/mcp.json';
}

/**
 * Runs the full wiring flow against `target`: merge, uvx probe, handshake.
 * Never throws for an expected degraded state — every problem becomes a check
 * line. Truly unexpected IO errors still propagate (the glue turns them into
 * an error message with context).
 */
export async function runWiring(io: WiringIo, target: WiringTarget): Promise<WiringOutcome> {
  const outcome: WiringOutcome = {
    scope: target.scope,
    file: target.file,
    checks: [],
    fileChanged: false,
  };

  await mergeStep(io, target, outcome);
  const uvxAvailable = await uvxStep(io, outcome);
  await handshakeStep(io, outcome, uvxAvailable);
  return outcome;
}

async function mergeStep(io: WiringIo, target: WiringTarget, outcome: WiringOutcome): Promise<void> {
  const label = fileLabel(target.scope);
  const existed = await io.pathExists(target.file);
  const current = existed ? await io.readFile(target.file) : '';
  const merged = mergeJsoncValue(current, mcpPath(target.scope), BASIC_MEMORY_SERVER_ENTRY);

  switch (merged.status) {
    case 'unchanged':
      outcome.checks.push({
        label,
        state: 'ok',
        detail: 'basic-memory server already configured — no change',
      });
      return;
    case 'updated': {
      await io.mkdirp(dirname(target.file));
      await io.writeFile(target.file, merged.next);
      outcome.fileChanged = true;
      outcome.checks.push({
        label,
        state: 'ok',
        detail: existed
          ? 'added the basic-memory server block'
          : 'created with the basic-memory server block',
      });
      return;
    }
    case 'conflict':
      outcome.checks.push({
        label,
        state: 'fail',
        detail: `${merged.reason ?? 'existing settings conflict'} — open the file and merge the block from configs/vscode.md manually`,
      });
      return;
    case 'malformed':
      outcome.checks.push({
        label,
        state: 'fail',
        detail: `could not parse the file: ${merged.reason ?? 'invalid JSONC'} — fix it and run wiring again; nothing was written`,
      });
      return;
  }
}

async function uvxStep(io: WiringIo, outcome: WiringOutcome): Promise<boolean> {
  const available = await io.uvxOnPath();
  if (available) {
    outcome.checks.push({ label: 'uvx', state: 'ok', detail: 'found on PATH' });
    return true;
  }
  outcome.checks.push({ label: 'uvx', state: 'fail', detail: UVX_INSTALL_HINT });
  return false;
}

async function handshakeStep(
  io: WiringIo,
  outcome: WiringOutcome,
  uvxAvailable: boolean,
): Promise<void> {
  if (!uvxAvailable) {
    outcome.checks.push({
      label: 'basic-memory server',
      state: 'warn',
      detail: 'not checked — install uv, then run wiring again',
    });
    return;
  }
  try {
    const info = await io.initializeServer();
    outcome.checks.push({
      label: 'basic-memory server',
      state: 'ok',
      detail: `initialize handshake succeeded — ${info.serverName} ${info.version}`,
    });
  } catch (err) {
    const detail =
      err instanceof UvxMissing
        ? err.hint
        : err instanceof ServerStartFailed || err instanceof ToolFailed
          ? err.message
          : 'initialize handshake failed — check the store setup with the repo install.sh';
    outcome.checks.push({ label: 'basic-memory server', state: 'fail', detail });
  }
}

/** `node:path.dirname` without importing path into every consumer. */
function dirname(file: string): string {
  const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return cut === -1 ? '.' : file.slice(0, cut);
}

/**
 * Renders the outcome as the summary the command surfaces — one line per
 * check.
 */
export function renderSummary(outcome: WiringOutcome): string {
  const mark: Record<CheckState, string> = { ok: '✓', warn: '⚠', fail: '✗' };
  const scopeLabel = outcome.scope === 'user' ? 'user settings' : 'workspace';
  const lines = outcome.checks.map((c) => `${mark[c.state]} ${c.label}: ${c.detail}`);
  return `Brainbag wiring (${scopeLabel}) — ${outcome.file}\n${lines.join('\n')}`;
}
