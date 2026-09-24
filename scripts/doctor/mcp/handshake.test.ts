// @vitest-environment node
//
// mcp.<client>.handshake per-row behavior from the matrix (error · manual;
// empty tool list warns): every verdict comes from the scripted fake MCP
// server variants — never real uvx (D4). The timeout case proves the kill
// path resolves instead of hanging the suite.

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configPath, type ClientName } from "../clients.ts";
import type { CheckContext, DoctorOptions } from "../types.ts";
import { withHome, type FixtureHome, type WithHomeOptions } from "../testing/withHome.ts";
import { buildHandshakeStdin, parseJsonRpcResponses, runHandshakeCheck } from "./handshake.ts";
import { matrixRow } from "./declarations.ts";

function ctxFor(fx: FixtureHome, timeoutMs = 10_000): CheckContext {
  const options: DoctorOptions = { fix: false, json: false, timeoutMs, noNetwork: true };
  return { env: fx.env, options };
}

function platformFor(client: ClientName): WithHomeOptions["platform"] {
  return client === "claude-desktop" ? "darwin" : "linux";
}

interface HandshakeRun {
  findings: Awaited<ReturnType<typeof runHandshakeCheck>>["findings"];
  skipped?: { reason: string };
}

async function runFor(
  client: ClientName,
  options: WithHomeOptions,
  timeoutMs = 10_000,
): Promise<HandshakeRun & { fx: FixtureHome }> {
  const fx = await withHome({ platform: platformFor(client), ...options });
  try {
    const result = await runHandshakeCheck(client, ctxFor(fx, timeoutMs));
    return { findings: result.findings, skipped: result.skipped, fx };
  } finally {
    await fx.dispose();
  }
}

const ALL_CLIENTS: readonly ClientName[] = [
  "claude-desktop",
  "claude-code",
  "cursor",
  "codex",
  "vscode",
];

describe("mcp.<client>.handshake — healthy", () => {
  it("handshakes the fake server through every client's own config entry and format", async () => {
    for (const client of ALL_CLIENTS) {
      const { findings, skipped: why } = await runFor(client, {
        clients: { [client]: "canonical" },
        mcpServer: "success",
      });
      expect(findings, `${client} should handshake cleanly`).toEqual([]);
      expect(why, `${client} should not skip`).toBeUndefined();
    }
  });
});

describe("mcp.<client>.handshake — failure verdicts from the fake variants", () => {
  it("empty tool list warns, not errors", async () => {
    const row = matrixRow("mcp.cursor.handshake");
    const { findings } = await runFor("cursor", { clients: { cursor: "canonical" }, mcpServer: "empty-tools" });
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe("warn");
    expect(findings[0].severity).not.toBe(row.severity); // the row's error is for real failures
    expect(findings[0].evidence.stage).toBe("tools-list");
    expect(findings[0].evidence.tools).toBe(0);
    expect(findings[0].fix.kind).toBe(row.fixKind);
  });

  it("timeout variant errors via the kill path — the run resolves, never hangs", async () => {
    const { findings } = await runFor(
      "cursor",
      { clients: { cursor: "canonical" }, mcpServer: "timeout" },
      400,
    );
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe(matrixRow("mcp.cursor.handshake").severity);
    expect(findings[0].evidence.stage).toBe("initialize");
    expect(findings[0].evidence.timeoutMs).toBe(400);
    expect(String(findings[0].evidence.detail)).toContain("timeout");
  }, 15_000);

  it("crash variant errors with the server's stderr as evidence", async () => {
    const { findings } = await runFor("cursor", { clients: { cursor: "canonical" }, mcpServer: "crash" });
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe(matrixRow("mcp.cursor.handshake").severity);
    expect(String(findings[0].evidence.detail)).toContain("boom");
  });

  it("garbage protocol variant errors at the initialize stage", async () => {
    const { findings } = await runFor("cursor", { clients: { cursor: "canonical" }, mcpServer: "garbage" });
    expect(findings).toHaveLength(1);
    expect(findings[0].severity).toBe(matrixRow("mcp.cursor.handshake").severity);
    expect(findings[0].evidence.stage).toBe("initialize");
    expect(String(findings[0].evidence.detail)).toContain("serverInfo");
  });

  it("a registered-but-unspawnable entry errors without spawning", async () => {
    const fx = await withHome({ clients: { cursor: "canonical" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      await fx.env.writeFile(
        file,
        JSON.stringify({ mcpServers: { "basic-memory": "not-an-object" } }),
      );
      const result = await runHandshakeCheck("cursor", ctxFor(fx));
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0].severity).toBe(matrixRow("mcp.cursor.handshake").severity);
      expect(String(result.findings[0].evidence.detail)).toContain("not a spawnable");
    } finally {
      await fx.dispose();
    }
  });

  it("a command that resolves to nothing errors as a spawn failure", async () => {
    const fx = await withHome({ clients: { cursor: "canonical" } });
    try {
      // No mcpServer fixture and no fake uvx on the PATH — the spawn port
      // reports "command not found" and the check turns it into an error.
      const result = await runHandshakeCheck("cursor", ctxFor(fx));
      expect(result.findings).toHaveLength(1);
      expect(String(result.findings[0].evidence.detail)).toContain("command not found");
    } finally {
      await fx.dispose();
    }
  });
});

describe("mcp.<client>.handshake — skip discipline", () => {
  it("skips when no entry is registered, naming server-registered as the owner", async () => {
    const { findings, skipped: why } = await runFor("cursor", { clients: { cursor: "no-server" } });
    expect(findings).toEqual([]);
    expect(why?.reason).toContain("server-registered");
  });

  it("skips when the config is missing or unparseable (config-parse owns it)", async () => {
    for (const variant of ["no-config", "unparseable"] as const) {
      const { findings, skipped: why } = await runFor("cursor", { clients: { cursor: variant } });
      expect(findings).toEqual([]);
      expect(why?.reason).toContain("config-parse");
    }
  });

  it("skips when the client is not installed", async () => {
    const { findings, skipped: why } = await runFor("cursor", {});
    expect(findings).toEqual([]);
    expect(why?.reason).toContain("not installed");
  });
});

describe("handshake wire helpers — unit", () => {
  it("buildHandshakeStdin sends initialize, the initialized notification, and tools/list", () => {
    const lines = buildHandshakeStdin().trim().split("\n").map((line) => JSON.parse(line) as { method: string });
    expect(lines.map((msg) => msg.method)).toEqual(["initialize", "notifications/initialized", "tools/list"]);
  });

  it("parseJsonRpcResponses indexes valid responses by id and ignores garbage lines", () => {
    const stdout = [
      "hello, this is not json",
      JSON.stringify({ jsonrpc: "2.0", id: 1, result: { serverInfo: { name: "basic-memory" } } }),
      "",
      JSON.stringify({ jsonrpc: "2.0", id: 2, result: { tools: [{ name: "search_notes" }] } }),
    ].join("\n");
    const parsed = parseJsonRpcResponses(stdout);
    expect(parsed.size).toBe(2);
    expect(parsed.get(1)?.serverInfo).toEqual({ name: "basic-memory" });
    expect(parsed.get(2)?.tools).toEqual([{ name: "search_notes" }]);
  });
});
