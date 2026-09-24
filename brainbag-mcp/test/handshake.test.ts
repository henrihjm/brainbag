import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/sdk/types.js";
import { describe, expect, it } from "vitest";

// The conformance target is the built artifact — the same file a client
// config points at (`node <repo>/brainbag-mcp/dist/index.js`).
const distEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));

function requireDist(): string {
  if (!existsSync(distEntry)) {
    throw new Error(
      "dist/index.js not found — run `npm run build` before `npm test`",
    );
  }
  return distEntry;
}

function fixtureEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    BRAINBAG_STORE: mkdtempSync(path.join(tmpdir(), "brainbag-store-")),
    BRAINBAG_STATE: mkdtempSync(path.join(tmpdir(), "brainbag-state-")),
  };
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface JsonRpcRequest {
  method: string;
  params?: Record<string, unknown>;
}

/**
 * Minimal newline-delimited JSON-RPC client over a server's stdio —
 * the same raw-handshake idiom the repo's README spot-check uses against
 * upstream, pointed at our own server.
 */
class StdioClient {
  private readonly child: ChildProcess;
  private readonly pending = new Map<
    number,
    (response: JsonRpcResponse) => void
  >();
  private readonly stderrChunks: string[] = [];

  constructor(entry: string, env: NodeJS.ProcessEnv) {
    this.child = spawn(process.execPath, [entry], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    this.child.stderr?.setEncoding("utf8");
    this.child.stderr?.on("data", (chunk: string) => {
      this.stderrChunks.push(chunk);
    });

    let buffer = "";
    this.child.stdout?.setEncoding("utf8");
    this.child.stdout?.on("data", (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const newlineIndex = buffer.indexOf("\n");
        if (newlineIndex === -1) {
          break;
        }
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line.length > 0) {
          this.dispatch(JSON.parse(line) as JsonRpcResponse);
        }
      }
    });
  }

  private dispatch(message: JsonRpcResponse): void {
    // Notifications (no id) carry no response to match.
    if (message.id === null || message.id === undefined) {
      return;
    }
    const resolve = this.pending.get(message.id);
    if (resolve === undefined) {
      return;
    }
    this.pending.delete(message.id);
    resolve(message);
  }

  request(id: number, request: JsonRpcRequest): Promise<JsonRpcResponse> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            `timed out waiting for response to ${request.method} (id ${id}); server stderr: ${this.stderrText()}`,
          ),
        );
      }, 10_000);
      this.pending.set(id, (response) => {
        clearTimeout(timer);
        resolve(response);
      });
      this.child.stdin?.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, ...request })}\n`,
      );
    });
  }

  notify(notification: { method: string; params?: Record<string, unknown> }): void {
    this.child.stdin?.write(
      `${JSON.stringify({ jsonrpc: "2.0", ...notification })}\n`,
    );
  }

  stderrText(): string {
    return this.stderrChunks.join("").trim();
  }

  async close(): Promise<void> {
    this.child.stdin?.end();
    await once(this.child, "exit");
  }
}

interface ToolSummary {
  name: string;
  title?: string;
  annotations?: { readOnlyHint?: boolean };
  inputSchema?: unknown;
}

interface ToolCallResult {
  content: Array<{ type: string; text?: string }>;
}

/** Handshake once and return the server's reported identity. */
async function initializeClient(
  client: StdioClient,
): Promise<{ name: string; version: string }> {
  const init = await client.request(1, {
    method: "initialize",
    params: {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "brainbag-mcp-conformance", version: "0.0.0" },
    },
  });
  expect(init.error).toBeUndefined();
  const { serverInfo } = init.result as {
    serverInfo: { name: string; version: string };
  };
  client.notify({ method: "notifications/initialized", params: {} });
  return serverInfo;
}

describe("stdio handshake conformance", () => {
  it("initializes, reports its identity, and registers the recall tool", async () => {
    const client = new StdioClient(requireDist(), fixtureEnv());
    try {
      const serverInfo = await initializeClient(client);
      expect(serverInfo.name).toBe("brainbag-mcp");
      expect(serverInfo.version).toBe("0.1.0");

      const tools = await client.request(2, { method: "tools/list" });
      expect(tools.error).toBeUndefined();
      const listed = (tools.result as { tools: ToolSummary[] }).tools;
      expect(listed.map((tool) => tool.name)).toEqual(["recall"]);
      expect(listed[0]?.annotations?.readOnlyHint).toBe(true);
      expect(listed[0]?.inputSchema).toHaveProperty("properties.query");
      expect(listed[0]?.inputSchema).toHaveProperty("properties.limit");
      expect(listed[0]?.inputSchema).toHaveProperty("properties.with_context");
    } finally {
      await client.close();
    }
  });

  it("calls recall against the committed fixture store and cites file paths", async () => {
    const env = fixtureEnv();
    env.BRAINBAG_STORE = fileURLToPath(
      new URL("../fixtures/store", import.meta.url),
    );
    const client = new StdioClient(requireDist(), env);
    try {
      await initializeClient(client);
      const call = await client.request(2, {
        method: "tools/call",
        params: {
          name: "recall",
          arguments: { query: "recall ranking", limit: 5 },
        },
      });
      expect(call.error).toBeUndefined();
      const result = call.result as ToolCallResult;
      expect(result.content[0]?.type).toBe("text");
      const payload = JSON.parse(result.content[0]?.text ?? "") as {
        storeEmpty: boolean;
        hits: Array<{
          title: string;
          permalink: string;
          path: string;
          locator: string;
          score: number;
        }>;
      };
      expect(payload.storeEmpty).toBe(false);
      expect(payload.hits.length).toBeGreaterThan(0);
      // Exact title-phrase boost puts the matching note first.
      expect(payload.hits[0]?.permalink).toBe("brainbag-mcp-recall-ranking");
      for (const hit of payload.hits) {
        expect(path.isAbsolute(hit.path)).toBe(true);
        expect(hit.locator).toMatch(/^(#|L)/);
      }
      expect(
        payload.hits[0]?.path.endsWith("brainbag-mcp-recall-ranking.md"),
      ).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("fails fast with a named fix when the store directory is missing", async () => {
    const env = fixtureEnv();
    env.BRAINBAG_STORE = path.join(
      tmpdir(),
      "brainbag-missing-store-does-not-exist",
    );

    const child = spawn(process.execPath, [requireDist()], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stderr = "";
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk;
    });
    const [exitCode] = (await once(child, "exit")) as [number | null, string | null];

    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/BRAINBAG_STORE/);
    expect(stderr).toMatch(/mkdir/);
  });
});
