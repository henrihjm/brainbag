/**
 * Minimal MCP-over-HTTP (streamable-http) client for one purpose: proxying
 * `search_notes` to the supervised basic-memory child. Every transport-level
 * failure surfaces as McpChildDownError so the API can answer a visible 503
 * instead of silently empty results.
 *
 * A fresh MCP session is negotiated per search — two cheap loopback round
 * trips that stay correct across child restarts, with no session cache to go
 * stale.
 */

const PROTOCOL_VERSION = "2025-03-26";
const CLIENT_NAME = "brainbag-serve";
const CLIENT_VERSION = "0.1.0";

export interface SearchResult {
  readonly path: string;
  readonly title: string;
  readonly score: number;
}

export class McpChildDownError extends Error {
  constructor(detail: string) {
    super(`basic-memory MCP child unavailable: ${detail}`);
    this.name = "McpChildDownError";
  }
}

export interface McpClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly fetchImpl?: typeof fetch;
  /** Vault-existence check used to map permalinks to vault-relative paths. */
  readonly pathExists?: (relPath: string) => Promise<boolean>;
}

interface JsonRpcBody {
  readonly result?: unknown;
  readonly error?: unknown;
}

interface RpcExchange {
  readonly body: JsonRpcBody;
  readonly sessionId: string | null;
}

async function rpc(
  opts: McpClientOptions,
  sessionId: string | null,
  body: Record<string, unknown>,
): Promise<RpcExchange> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    "mcp-protocol-version": PROTOCOL_VERSION,
  };
  if (sessionId !== null) headers["mcp-session-id"] = sessionId;

  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(`${opts.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch (err) {
    throw new McpChildDownError(describeError(err));
  }
  const responseSessionId = response.headers.get("mcp-session-id");
  if (!response.ok)
    throw new McpChildDownError(`HTTP ${response.status} from /mcp`);
  return { body: await parseRpcBody(response), sessionId: responseSessionId };
}

async function parseRpcBody(response: Response): Promise<JsonRpcBody> {
  const text = await response.text();
  if (text.trim().length === 0) return {};
  const contentType = response.headers.get("content-type") ?? "";
  const payloads = contentType.includes("text/event-stream")
    ? sseDataPayloads(text)
    : [text];
  for (const payload of payloads) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      throw new McpChildDownError("unparseable JSON-RPC response");
    }
    if (isRecord(parsed) && parsed.error !== undefined) {
      throw new McpChildDownError(
        `JSON-RPC error: ${JSON.stringify(parsed.error)}`,
      );
    }
    if (
      isRecord(parsed) &&
      ("result" in parsed || parsed.method !== undefined)
    ) {
      return parsed;
    }
  }
  throw new McpChildDownError("JSON-RPC response carried no result");
}

function sseDataPayloads(text: string): string[] {
  return text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

/** Readiness probe: an initialize handshake that resolves to true/false. */
export async function probeChild(opts: McpClientOptions): Promise<boolean> {
  try {
    await initializeSession(opts);
    return true;
  } catch {
    return false;
  }
}

async function initializeSession(
  opts: McpClientOptions,
): Promise<string | null> {
  const { body, sessionId } = await rpc(opts, null, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    },
  });
  if (body.error !== undefined) {
    throw new McpChildDownError(
      `initialize failed: ${JSON.stringify(body.error)}`,
    );
  }
  return sessionId;
}

export async function searchNotes(
  query: string,
  opts: McpClientOptions,
): Promise<SearchResult[]> {
  const sessionId = await initializeSession(opts);
  await rpc(opts, sessionId, {
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  const { body } = await rpc(opts, sessionId, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "search_notes", arguments: { query } },
  });
  const result = body.result;
  if (isRecord(result) && result.isError === true) {
    throw new McpChildDownError("search_notes reported a tool error");
  }
  const payload = toolPayload(result);
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new McpChildDownError("unparseable search_notes payload");
  }
  return parseSearchResults(
    parsed,
    opts.pathExists ?? (() => Promise.resolve(false)),
  );
}

/** Concatenates the text blocks of a tools/call result. */
function toolPayload(result: unknown): string {
  if (!isRecord(result)) return "";
  const content = result.content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (
      isRecord(block) &&
      block.type === "text" &&
      typeof block.text === "string"
    ) {
      parts.push(block.text);
    }
  }
  return parts.join("\n");
}

/**
 * Maps raw search_notes items to the API shape. basic-memory reports
 * project-prefixed permalinks (`main/research/identity`); the vault-relative
 * path is recovered by checking which candidate exists on disk, and the raw
 * permalink is kept as the path when nothing on disk matches.
 */
export async function parseSearchResults(
  raw: unknown,
  pathExists: (relPath: string) => Promise<boolean>,
): Promise<SearchResult[]> {
  const items = Array.isArray(raw) ? raw : resultsOf(raw);
  const results: SearchResult[] = [];
  for (const item of items) {
    const result = await toSearchResult(item, pathExists);
    if (result) results.push(result);
  }
  return results;
}

function resultsOf(raw: unknown): unknown[] {
  if (!isRecord(raw)) return [];
  const results = raw.results;
  return Array.isArray(results) ? results : [];
}

const PATH_FIELDS = ["path", "file_path", "note_path", "file"] as const;

async function toSearchResult(
  item: unknown,
  pathExists: (relPath: string) => Promise<boolean>,
): Promise<SearchResult | null> {
  if (!isRecord(item)) return null;
  const score = typeof item.score === "number" ? item.score : 0;
  const titleField = typeof item.title === "string" ? item.title : undefined;

  for (const field of PATH_FIELDS) {
    const direct = item[field];
    if (typeof direct === "string" && direct.length > 0) {
      return { path: direct, title: titleField ?? stemOf(direct), score };
    }
  }

  const permalink = item.permalink;
  if (typeof permalink === "string" && permalink.length > 0) {
    const stripped = permalink.slice(permalink.indexOf("/") + 1);
    for (const candidate of [stripped, `${stripped}.md`]) {
      if (candidate.length > 0 && (await pathExists(candidate))) {
        return {
          path: candidate,
          title: titleField ?? stemOf(candidate),
          score,
        };
      }
    }
    return { path: permalink, title: titleField ?? stemOf(permalink), score };
  }
  return null;
}

function stemOf(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base.replace(/\.md$/i, "");
}
