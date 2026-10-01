// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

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

describe("stdio handshake conformance", () => {
  it("initializes, reports its identity, and lists an empty tool registry", async () => {
    const client = new StdioClient(requireDist(), fixtureEnv());
    try {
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
      expect(serverInfo.name).toBe("brainbag-mcp");
      expect(serverInfo.version).toBe("0.1.0");

      client.notify({ method: "notifications/initialized", params: {} });

      const tools = await client.request(2, { method: "tools/list" });

      expect(tools.error).toBeUndefined();
      expect((tools.result as { tools: unknown[] }).tools).toEqual([]);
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
