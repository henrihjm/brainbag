// @vitest-environment node
//
// Self-tests for the fake MCP server (spec D4): every variant behaves exactly
// as scripted over the real MCP stdio wire (newline-delimited JSON-RPC 2.0),
// and the timeout variant is ended by the Environment port's kill path rather
// than hanging a run.
//
// This file drives the fake directly via the Node runtime itself — never a
// real tool. The offline guard pins this file to spawning process.execPath
// only.

import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writeMcpServerFile, type McpServerVariant } from "./mcp-server.ts";
import { withHome } from "./withHome.ts";

interface DriveResult {
  /** Complete stdout lines received before the run ended. */
  lines: string[];
  code: number | null;
  signal: string | null;
  stderr: string;
}

/** A JSON-RPC request line. */
function request(id: number, method: string): string {
  return JSON.stringify({ jsonrpc: "2.0", id, method, params: {} });
}

/**
 * Spawn the fake under the Node runtime, write the request lines (stdin stays
 * open — a served session is a live one), collect stdout lines for a bounded
 * window, then SIGTERM and await exit. The collect window bounds the whole
 * test; nothing here can hang.
 */
async function drive(variant: McpServerVariant, input: readonly string[], collectMs = 500): Promise<DriveResult> {
  const dir = await mkdtemp(join(tmpdir(), "doctor-mcp-"));
  try {
    const script = await writeMcpServerFile(dir, variant);
    return await new Promise<DriveResult>((resolve) => {
      const child = spawn(process.execPath, [script, `--fake-variant=${variant}`], {
        stdio: ["pipe", "pipe", "pipe"],
      });
      const lines: string[] = [];
      let stderr = "";
      let out = "";
      let settled = false;
      const finish = (code: number | null, signal: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(collectTimer);
        resolve({ lines, code, signal, stderr });
      };
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        out += chunk;
        let idx: number;
        while ((idx = out.indexOf("\n")) >= 0) {
          lines.push(out.slice(0, idx));
          out = out.slice(idx + 1);
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.on("exit", (code, signal) => finish(code, signal));
      // Bounded collect, then kill — 'exit' resolves the promise.
      const collectTimer = setTimeout(() => child.kill("SIGTERM"), collectMs);
      for (const line of input) child.stdin.write(`${line}\n`);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("fake MCP server — wire behavior per variant", () => {
  it("success: initialize yields serverInfo, tools/list yields the fake tool, then stays alive until killed", async () => {
    const res = await drive("success", [request(1, "initialize"), request(2, "tools/list")], 400);
    expect(res.lines).toHaveLength(2);
    const init = JSON.parse(res.lines[0] as string) as { id: number; result: { serverInfo: { name: string } } };
    expect(init.id).toBe(1);
    expect(init.result.serverInfo.name).toBe("basic-memory");
    const tools = JSON.parse(res.lines[1] as string) as { id: number; result: { tools: { name: string }[] } };
    expect(tools.id).toBe(2);
    expect(tools.result.tools.map((tool) => tool.name)).toEqual(["search_notes"]);
    // Answered while alive, then ended by the harness kill — not by exiting.
    expect(res.signal).toBe("SIGTERM");
  });

  it("empty-tools: the handshake succeeds but the tool list is empty (the warn-not-error case)", async () => {
    const res = await drive("empty-tools", [request(1, "initialize"), request(2, "tools/list")], 400);
    expect(res.lines).toHaveLength(2);
    const tools = JSON.parse(res.lines[1] as string) as { result: { tools: unknown[] } };
    expect(tools.result.tools).toEqual([]);
  });

  it("garbage: the reply to any input is not JSON-RPC", async () => {
    const res = await drive("garbage", [request(1, "initialize")], 400);
    expect(res.lines.length).toBeGreaterThanOrEqual(1);
    expect(() => JSON.parse(res.lines[0] as string)).toThrow();
  });

  it("crash: exits non-zero promptly with a boom on stderr and no stdout", async () => {
    const res = await drive("crash", [], 400);
    expect(res.code).toBe(1);
    expect(res.lines).toEqual([]);
    expect(res.stderr).toContain("boom");
  });

  it("timeout: never answers and never exits — the harness kill is the only ending", async () => {
    const res = await drive("timeout", [request(1, "initialize")], 500);
    expect(res.lines).toEqual([]);
    expect(res.signal).toBe("SIGTERM");
  });
});

describe("fake MCP server — through the Environment port (fixture PATH)", () => {
  it("timeout variant actually times out under the port kill path — the run resolves, never hangs", async () => {
    const fx = await withHome({ mcpServer: "timeout" });
    try {
      const started = Date.now();
      const res = await fx.env.spawn(["uvx", "--prerelease=allow", "basic-memory", "mcp"], { timeoutMs: 300 });
      expect(res.timedOut).toBe(true);
      expect(res.spawnError).toBeNull();
      expect(res.signal).toBe("SIGTERM");
      expect(Date.now() - started).toBeLessThan(3_000);
    } finally {
      await fx.dispose();
    }
  });

  it("success variant spawned as `uvx ... mcp` resolves run-to-completion with no unsolicited output", async () => {
    const fx = await withHome({ mcpServer: "success" });
    try {
      const res = await fx.env.spawn(["uvx", "--prerelease=allow", "basic-memory", "mcp"], { timeoutMs: 1_000 });
      // The scaffold port ignores stdin, so nothing drives the wire here: the
      // fake proves it says nothing unsolicited and ends cleanly (stdin EOF).
      expect(res.timedOut).toBe(false);
      expect(res.code).toBe(0);
      expect(res.stdout).toBe("");
    } finally {
      await fx.dispose();
    }
  });
});

describe("fake MCP server — builder integration", () => {
  const tempDirs: string[] = [];
  afterAll(async () => {
    await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("withHome({ mcpServer }) lays the scripted server down AS uvx on the fake PATH", async () => {
    const fx = await withHome({ mcpServer: "success" });
    try {
      expect(fx.mcpServer).toEqual({ path: join(fx.fakeBin, "uvx"), variant: "success" });
      expect(await fx.env.which("uvx")).toBe(join(fx.fakeBin, "uvx"));
    } finally {
      await fx.dispose();
    }
  });

  it("mcpServer overrides a plain uvx placeholder when both are requested", async () => {
    const fx = await withHome({ tools: { uvx: "fake" }, mcpServer: "crash" });
    try {
      expect(fx.mcpServer).toEqual({ path: join(fx.fakeBin, "uvx"), variant: "crash" });
    } finally {
      await fx.dispose();
    }
  });

  it("no mcpServer requested — the fixture reports null and which() still misses uvx", async () => {
    const fx = await withHome({});
    try {
      expect(fx.mcpServer).toBeNull();
      expect(await fx.env.which("uvx")).toBeNull();
    } finally {
      await fx.dispose();
    }
  });

  it("direct-drive file writes standalone scripts that run under the Node runtime", async () => {
    const dir = await mkdtemp(join(tmpdir(), "doctor-mcp-file-"));
    tempDirs.push(dir);
    const script = await writeMcpServerFile(dir, "success");
    expect(script.startsWith(join(dir, "fake-mcp-success.mjs"))).toBe(true);
  });
});
