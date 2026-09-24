import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

// ---------------------------------------------------------------------------
// Public surface (spec: "The shared core" — McpClient per the pinned sample)
// ---------------------------------------------------------------------------

/** One hit from `search_notes`, shaped for digest rendering and tree previews. */
export interface SearchHit {
  /** Server-generated kebab-case permalink, e.g. "auth-rate-limiting". '' when the server omits it. */
  permalink: string;
  title: string;
  excerpt: string;
  /** Store-relative folder; '' for the store root. */
  folder: string;
  /** Parsed `- [category] text` lines from the hit's content. */
  observations: string[];
}

/** One row of `recent_activity`. */
export interface RecentActivityItem {
  permalink: string;
  title: string;
  /** Server timestamp, as sent (ISO in practice). */
  at: string;
}

export interface WriteNoteInput {
  title: string;
  /** Store-relative folder; '' (project root) when omitted. */
  folder?: string;
  /** Full note body — fenced selection, source block, observations. */
  content: string;
  /** Targets to relate to; emitted as `- relates_to [[target]]` lines. */
  relatesTo?: string[];
}

export interface WriteNoteResult {
  permalink: string;
  path: string;
  action?: string;
  checksum?: string;
}

export interface EditNoteResult {
  path: string;
}

export interface ServerInfo {
  serverName: string;
  version: string;
}

/** The client surface every feature codes against. */
export interface McpClient {
  initialize(): Promise<ServerInfo>;
  searchNotes(query: string, limit?: number): Promise<SearchHit[]>;
  recentActivity(limit?: number): Promise<RecentActivityItem[]>;
  writeNote(input: WriteNoteInput): Promise<WriteNoteResult>;
  editNote(permalink: string, content: string): Promise<EditNoteResult>;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Typed error family — no error reaches the user as a raw stack
// ---------------------------------------------------------------------------

/** The installer one-liner from the repo's install.sh (step [1/5] uv). */
export const UVX_INSTALL_HINT =
  "uv was not found on PATH. Install it with: curl -LsSf https://astral.sh/uv/install.sh | sh " +
  "— then run the brainbag install.sh to set up basic-memory.";

/** `uvx` itself is missing. Carries the installer one-liner as `hint`. */
export class UvxMissing extends Error {
  readonly kind = 'UvxMissing' as const;
  readonly hint: string;

  constructor(message = 'The `uvx` executable was not found on PATH.', hint = UVX_INSTALL_HINT) {
    super(message);
    this.name = 'UvxMissing';
    this.hint = hint;
  }
}

/** The server could not be spawned, crashed, or exited before responding. */
export class ServerStartFailed extends Error {
  readonly kind = 'ServerStartFailed' as const;

  constructor(message: string) {
    super(message);
    this.name = 'ServerStartFailed';
  }
}

/** The server answered a request with an error, or a request timed out. */
export class ToolFailed extends Error {
  readonly kind = 'ToolFailed' as const;

  constructor(message: string) {
    super(message);
    this.name = 'ToolFailed';
  }
}

export type McpError = UvxMissing | ServerStartFailed | ToolFailed;

// ---------------------------------------------------------------------------
// Spawn configuration
// ---------------------------------------------------------------------------

export const BASIC_MEMORY_COMMAND = 'uvx';

/**
 * `--prerelease=allow` is load-bearing: basic-memory relies on FastMCP
 * pre-release dependencies, so every uvx invocation must carry it
 * (see configs/vscode.md and install.sh, which enforce the same flag).
 */
export const BASIC_MEMORY_ARGS = ['--prerelease=allow', 'basic-memory', 'mcp'] as const;

const CLIENT_INFO = { name: 'brainbag-vscode', version: '0.1.0' };
const MCP_PROTOCOL_VERSION = '2025-06-18';
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
/** Generous: first `uvx` run may resolve/download basic-memory. */
const DEFAULT_INITIALIZE_TIMEOUT_MS = 120_000;
const STDERR_TAIL_BYTES = 2_000;

export interface McpClientOptions {
  /** Defaults to `uvx`. Overridable for tests. */
  command?: string;
  /** Defaults to BASIC_MEMORY_ARGS (mandatory `--prerelease=allow`). Overridable for tests. */
  args?: string[];
  /** Extra environment for the child (merged over the parent's; `undefined` inherits). */
  env?: NodeJS.ProcessEnv;
  /** Per-tool-call timeout. */
  requestTimeoutMs?: number;
  /** Handshake timeout (covers uvx package resolution on cold start). */
  initializeTimeoutMs?: number;
}

// ---------------------------------------------------------------------------
// JSON-RPC plumbing types (narrowed from `unknown` — nothing is trusted blindly)
// ---------------------------------------------------------------------------

interface JsonRpcResponse {
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// ---------------------------------------------------------------------------
// Pure mapping helpers (exported so unit tests can pin them directly)
// ---------------------------------------------------------------------------

/** Pulls the concatenated text out of an MCP tool result's content array. */
export function textFromToolResult(result: unknown): string {
  if (!isRecord(result) || !Array.isArray(result.content)) return '';
  return result.content
    .filter(isRecord)
    .filter((item) => item.type === 'text' && typeof item.text === 'string')
    .map((item) => item.text as string)
    .join('\n');
}

/**
 * Prefers the MCP `structuredContent` field; falls back to parsing the text
 * as JSON (FastMCP emits both for dict-returning tools).
 */
export function structuredFromToolResult(result: unknown): unknown {
  if (isRecord(result) && isRecord(result.structuredContent)) {
    // FastMCP's `wrap_result` envelope (`_meta.fastmcp.wrap_result`) nests the
    // tool's own payload one level down under `result` — unwrap it when present.
    const wrapped = result.structuredContent.result;
    return wrapped !== undefined ? wrapped : result.structuredContent;
  }
  const text = textFromToolResult(result);
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Extracts `- [category] text` lines (the store's observation convention). */
export function parseObservations(content: string): string[] {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^- \[.+?\]/.test(line));
}

/** Maps one raw `search_notes` result row to the spec's SearchHit. */
export function mapSearchHit(raw: unknown): SearchHit {
  const row = isRecord(raw) ? raw : {};
  const content = typeof row.content === 'string' ? row.content : '';
  const filePath = typeof row.file_path === 'string' ? row.file_path : '';
  const folder = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '';
  return {
    permalink: typeof row.permalink === 'string' ? row.permalink : '',
    title: typeof row.title === 'string' ? row.title : '',
    excerpt: content || (typeof row.matched_chunk === 'string' ? row.matched_chunk : ''),
    folder,
    observations: parseObservations(content),
  };
}

/** Maps one raw `recent_activity` row (json output) to the spec's shape. */
export function mapRecentRow(raw: unknown): RecentActivityItem {
  const row = isRecord(raw) ? raw : {};
  const firstString = (...keys: string[]): string => {
    for (const key of keys) {
      const value = row[key];
      if (typeof value === 'string' && value) return value;
    }
    return '';
  };
  return {
    permalink: firstString('permalink', 'entity'),
    title: firstString('title', 'name'),
    at: firstString('updated_at', 'created_at', 'timestamp', 'at'),
  };
}

/** Appends `- relates_to [[target]]` lines — relations are content-level in basic-memory. */
export function withRelations(content: string, relatesTo?: string[]): string {
  if (!relatesTo || relatesTo.length === 0) return content;
  const lines = relatesTo.map((target) => `- relates_to [[${target}]]`);
  return `${content.replace(/\n+$/, '')}\n${lines.join('\n')}\n`;
}

function rowsFromArray(value: unknown): Record<string, unknown>[] {
  const array = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.results)
      ? value.results
      : [];
  return array.filter(isRecord);
}

function firstMarkdownPath(text: string): string | null {
  const match = /[^\s"'`]+\.md\b/.exec(text);
  return match ? match[0] : null;
}

/** `file_path: <path>` lines survive filenames with spaces; the bare .md regex would truncate at whitespace. */
export function filePathFromLabelLine(text: string): string | null {
  const match = /^file_path:\s*(.+)$/m.exec(text);
  const value = match?.[1].trim();
  return value ? value : null;
}

function head(text: string, max = 200): string {
  const trimmed = text.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`;
}

// ---------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------

/**
 * Speaks JSON-RPC 2.0 with the upstream basic-memory MCP server over stdio.
 *
 * - Lazy: no process until the first request.
 * - One initialize handshake, memoized; concurrent first callers share it.
 * - Per-request timeout; a timed-out server is killed and the request rejected.
 * - Crash restart: if the child dies between or during requests, the next
 *   request transparently spawns a fresh server.
 *
 * Deliberately free of any `vscode` import so it unit-tests in plain node;
 * the per-window shared instance lives in `shared.ts`.
 */
export class BasicMemoryMcpClient implements McpClient {
  readonly command: string;
  readonly args: string[];

  private readonly env: NodeJS.ProcessEnv | undefined;
  private readonly requestTimeoutMs: number;
  private readonly initializeTimeoutMs: number;

  private child: ChildProcessWithoutNullStreams | undefined;
  private readyPromise: Promise<ServerInfo> | undefined;
  private pending = new Map<number, Pending>();
  private buffer = '';
  private stderrTail = '';
  private nextId = 1;

  constructor(options: McpClientOptions = {}) {
    this.command = options.command ?? BASIC_MEMORY_COMMAND;
    this.args = options.args ?? [...BASIC_MEMORY_ARGS];
    this.env = options.env;
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.initializeTimeoutMs = options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS;
  }

  /** Whether a live server process is attached (test/diagnostics seam). */
  get running(): boolean {
    return this.child !== undefined && this.child.exitCode === null && !this.child.killed;
  }

  initialize(): Promise<ServerInfo> {
    return this.ensureReady();
  }

  async searchNotes(query: string, limit?: number): Promise<SearchHit[]> {
    // Without output_format:"json" the server returns a Markdown digest whose
    // rows cannot be mapped — the JSON shape (results[] with permalink/content/
    // file_path) is required for SearchHit.
    const args: Record<string, unknown> = { query, output_format: 'json' };
    if (limit !== undefined) args.page_size = limit;
    const result = await this.callTool('search_notes', args);
    return rowsFromArray(structuredFromToolResult(result)).map(mapSearchHit);
  }

  async recentActivity(limit?: number): Promise<RecentActivityItem[]> {
    // JSON rows carry created_at/updated_at; the default Markdown digest does not.
    const args: Record<string, unknown> = { output_format: 'json' };
    if (limit !== undefined) args.page_size = limit;
    const result = await this.callTool('recent_activity', args);
    return rowsFromArray(structuredFromToolResult(result)).map(mapRecentRow);
  }

  async writeNote(input: WriteNoteInput): Promise<WriteNoteResult> {
    // 0.23.2's write_note takes `directory` (aliases folder/dir/path) as a
    // required argument; `output_format: "json"` makes the response carry
    // permalink/file_path/checksum instead of a human summary.
    const result = await this.callTool('write_note', {
      title: input.title,
      content: withRelations(input.content, input.relatesTo),
      directory: input.folder ?? '',
      output_format: 'json',
    });
    const structured = structuredFromToolResult(result);
    if (!isRecord(structured)) {
      throw new ToolFailed(`write_note returned an unreadable response: ${head(textFromToolResult(result))}`);
    }
    const permalink = typeof structured.permalink === 'string' ? structured.permalink : '';
    const path =
      typeof structured.file_path === 'string'
        ? structured.file_path
        : typeof structured.path === 'string'
          ? structured.path
          : '';
    const action = typeof structured.action === 'string' ? structured.action : undefined;
    const checksum = typeof structured.checksum === 'string' ? structured.checksum : undefined;
    const serverError = structured.error;
    if (typeof serverError === 'string' && serverError) {
      // A duplicate title comes back as a conflict that still names the existing
      // note's permalink — return it so callers can offer the prefer-edit append
      // (AGENTS.md) instead of erroring. Any other server error keeps failing.
      if (action === 'conflict' && permalink) {
        return { permalink, path, action, checksum };
      }
      throw new ToolFailed(`write_note failed: ${serverError}`);
    }
    if (!permalink && !path) {
      throw new ToolFailed(`write_note response carried no permalink or path: ${head(textFromToolResult(result))}`);
    }
    return { permalink, path, action, checksum };
  }

  async editNote(permalink: string, content: string): Promise<EditNoteResult> {
    // Re-capture appends to the existing note (AGENTS.md: prefer edit over
    // duplicate). 0.23.2 edit_note: identifier + operation + content.
    const result = await this.callTool('edit_note', {
      identifier: permalink,
      operation: 'append',
      content,
    });
    const text = textFromToolResult(result);
    const structured = structuredFromToolResult(result);
    const path =
      firstStringField(structured, 'file_path', 'path', 'note_path') ??
      filePathFromLabelLine(text) ??
      firstMarkdownPath(text);
    if (!path) {
      throw new ToolFailed(`edit_note response missing a file path: ${head(text)}`);
    }
    return { path };
  }

  dispose(): void {
    this.teardown(new ServerStartFailed('Brainbag MCP client was disposed.'), { kill: true });
  }

  // -- internals ------------------------------------------------------------

  private ensureReady(): Promise<ServerInfo> {
    if (this.readyPromise) return this.readyPromise;
    const started = this.start();
    this.readyPromise = started;
    started.catch(() => {
      // Let the next caller retry a failed start from a clean slate.
      if (this.readyPromise === started) this.readyPromise = undefined;
    });
    return started;
  }

  private start(): Promise<ServerInfo> {
    return new Promise<ServerInfo>((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(this.command, this.args, { env: this.env, stdio: 'pipe' });
      } catch (err) {
        reject(new ServerStartFailed(`Failed to spawn ${this.command}: ${errorMessage(err)}`));
        return;
      }
      this.child = child;
      this.buffer = '';
      this.stderrTail = '';

      child.on('error', (err: NodeJS.ErrnoException) => {
        const typed =
          err.code === 'ENOENT'
            ? new UvxMissing(`\`${this.command}\` was not found on PATH.`, UVX_INSTALL_HINT)
            : new ServerStartFailed(`Failed to start ${this.command}: ${err.message}`);
        this.teardown(typed);
        reject(typed);
      });

      child.on('exit', (code, signal) => {
        // Keep the tail for the failure message before the state is dropped.
        const detail = this.stderrTail ? ` stderr: ${head(this.stderrTail)}` : '';
        const reason = signal ? `killed by ${signal}` : `exit code ${code ?? 'unknown'}`;
        this.teardown(new ServerStartFailed(`basic-memory server stopped (${reason}).${detail}`));
      });

      child.stdout.on('data', (chunk: Buffer) => this.handleStdout(chunk));
      child.stderr.on('data', (chunk: Buffer) => {
        this.stderrTail = (this.stderrTail + chunk.toString('utf8')).slice(-STDERR_TAIL_BYTES);
      });
      // A dead child's pipe can surface EPIPE on write — fail in-flight
      // requests instead of letting the error escape unhandled.
      child.stdin.on('error', () => {
        this.teardown(new ServerStartFailed('basic-memory server closed its input stream.'));
      });

      this.sendRequest('initialize', {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: CLIENT_INFO,
      }, this.initializeTimeoutMs)
        .then((result) => {
          const info = isRecord(result) && isRecord(result.serverInfo) ? result.serverInfo : {};
          const serverInfo: ServerInfo = {
            serverName: typeof info.name === 'string' ? info.name : 'basic-memory',
            version: typeof info.version === 'string' ? info.version : 'unknown',
          };
          // MCP requires the initialized notification to finish the handshake.
          this.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          resolve(serverInfo);
        })
        .catch(reject);
    });
  }

  private async callTool(toolName: string, args: Record<string, unknown>): Promise<unknown> {
    await this.ensureReady();
    const params = { name: toolName, arguments: args };
    try {
      return await this.sendRequest('tools/call', params, this.requestTimeoutMs);
    } catch (err) {
      if (!(err instanceof ServerStartFailed)) throw err;
      // The server died around this request — before it was answered, so
      // nothing was applied. Restart once and try again (timeouts never
      // retry: the server may still be processing a write).
      this.teardown(err);
      await this.ensureReady();
      return await this.sendRequest('tools/call', params, this.requestTimeoutMs);
    }
  }

  private sendRequest(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const child = this.child;
    if (!child) {
      return Promise.reject(new ServerStartFailed('MCP server is not running.'));
    }
    return new Promise<unknown>((resolve, reject) => {
      const id = this.nextId++;
      const pending: Pending = {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = setTimeout(() => {
        // Delete first so the teardown below does not double-reject this entry.
        this.pending.delete(id);
        this.teardown(new ToolFailed(`${method} (${this.command}) timed out after ${timeoutMs}ms.`));
        pending.reject(new ToolFailed(`Request to basic-memory timed out: ${method} after ${timeoutMs}ms.`));
      }, timeoutMs);
      this.pending.set(id, pending);
      this.send({ jsonrpc: '2.0', id, method, params });
    });
  }

  private send(message: { jsonrpc: '2.0'; id?: number; method: string; params?: unknown }): void {
    const child = this.child;
    if (!child) return;
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private handleStdout(chunk: Buffer): void {
    this.buffer += chunk.toString('utf8');
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex >= 0) {
      const line = this.buffer.slice(0, newlineIndex).trim();
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line) this.handleLine(line);
      newlineIndex = this.buffer.indexOf('\n');
    }
  }

  private handleLine(line: string): void {
    let message: JsonRpcResponse;
    try {
      message = JSON.parse(line) as JsonRpcResponse;
    } catch {
      // Not JSON on stdout — record it so protocol drift surfaces in failure
      // messages instead of being dropped silently.
      this.stderrTail = (this.stderrTail + `\n[stdout] ${line}`).slice(-STDERR_TAIL_BYTES);
      return;
    }
    if (message.id === null || message.id === undefined) return; // notification
    if (typeof message.id !== 'number') return; // we only send numeric ids — not ours
    const pending = this.pending.get(message.id);
    if (!pending) return; // late answer to an already-timed-out request
    this.pending.delete(message.id);
    if (message.error) {
      pending.reject(new ToolFailed(`basic-memory error ${message.error.code}: ${message.error.message}`));
      return;
    }
    if (isRecord(message.result) && message.result.isError === true) {
      pending.reject(new ToolFailed(head(textFromToolResult(message.result)) || 'basic-memory tool reported an error.'));
      return;
    }
    pending.resolve(message.result);
  }

  private teardown(reason: Error, options: { kill?: boolean } = {}): void {
    const child = this.child;
    this.child = undefined;
    this.readyPromise = undefined;
    this.buffer = '';
    const failures = [...this.pending.values()];
    this.pending.clear();
    for (const pending of failures) pending.reject(reason);
    if (child && options.kill && child.exitCode === null && !child.killed) {
      child.kill();
    }
  }
}

function firstStringField(value: unknown, ...keys: string[]): string | null {
  if (!isRecord(value)) return null;
  for (const key of keys) {
    const field = value[key];
    if (typeof field === 'string' && field) return field;
  }
  return null;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
