// mcp.<client>.handshake (matrix: error · manual, warn on empty tools) — can
// the doctor actually SPEAK to the configured server?
//
// Config checks prove the entry exists; only a live stdio exchange proves it
// works. The check spawns the client's own configured command (never a
// hard-coded one), writes a minimal MCP handshake — `initialize`, the
// `notifications/initialized` ceremony, `tools/list` — as newline-delimited
// JSON-RPC 2.0, and classifies the outcome:
//
//   timeout (kill path)   → error  no answer within the budget
//   spawn failure         → error  command missing/unrunnable
//   non-zero exit         → error  the server crashed before answering
//   no/malformed replies  → error  protocol garbage
//   handshake OK, 0 tools → warn   server up but exposes nothing
//
// D5: the timeout defaults to 10 s (--timeout), kill-and-report, never hang.
// The fix is manual — a broken server is command-level repair (env.* fixes
// first), then re-run.

import { CLIENT_DISPLAY_NAMES, RESTART_HINTS, type ClientName } from "../clients.ts";
import type { CheckContext, CheckResult, EvidenceValue, SpawnResult } from "../types.ts";
import {
  baseEvidence,
  entryCommand,
  findServerEntry,
  resolveForDownstreamChecks,
  serversObjectFor,
} from "./config-state.ts";
import { matrixRow, skipped } from "./declarations.ts";

/** The exact stdio payload the check sends: init ceremony, then tools/list. */
export function buildHandshakeStdin(): string {
  const initialize = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "brainbag-doctor", version: "0.0.0" },
    },
  };
  const initialized = { jsonrpc: "2.0", method: "notifications/initialized" };
  const toolsList = { jsonrpc: "2.0", id: 2, method: "tools/list" };
  return [initialize, initialized, toolsList].map((msg) => JSON.stringify(msg)).join("\n") + "\n";
}

/** Parse newline-delimited JSON-RPC responses into a map by id; non-JSON lines are ignored. */
export function parseJsonRpcResponses(stdout: string): Map<number, Record<string, unknown>> {
  const byId = new Map<number, Record<string, unknown>>();
  for (const line of stdout.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const msg = JSON.parse(line) as { id?: unknown; result?: unknown };
      if (typeof msg.id === "number" && msg.result !== null && typeof msg.result === "object") {
        byId.set(msg.id, msg.result as Record<string, unknown>);
      }
    } catch {
      // Protocol garbage on this line — its absence is what the check reports.
    }
  }
  return byId;
}

interface HandshakeOutcome {
  kind: "healthy" | "timeout" | "spawn" | "crash" | "protocol" | "empty-tools";
  /** Which exchange stage failed (protocol/timeout evidence). */
  stage?: "initialize" | "tools-list";
  detail?: string;
  /** Tool count when the handshake got that far. */
  tools?: number;
}

/** Pure classifier: spawn output in, one outcome out. Exported for tests. */
export function classifyHandshake(result: SpawnResult): HandshakeOutcome {
  if (result.timedOut) {
    return { kind: "timeout", stage: "initialize", detail: "no answer within the timeout budget" };
  }
  if (result.spawnError !== null) {
    return { kind: "spawn", detail: result.spawnError };
  }
  if (result.code !== 0) {
    const tail = result.stderr.trimEnd().split("\n").slice(-2).join("\n");
    return {
      kind: "crash",
      detail:
        `server exited with ${result.signal !== null ? `signal ${result.signal}` : `code ${result.code ?? "null"}`}` +
        (tail === "" ? "" : `: ${tail.slice(-200)}`),
    };
  }
  const responses = parseJsonRpcResponses(result.stdout);
  const init = responses.get(1);
  const serverInfo = init?.serverInfo;
  if (init === undefined || serverInfo === null || typeof serverInfo !== "object") {
    return { kind: "protocol", stage: "initialize", detail: "no valid initialize response with serverInfo" };
  }
  const tools = responses.get(2)?.tools;
  if (!Array.isArray(tools)) {
    return { kind: "protocol", stage: "tools-list", detail: "no valid tools/list response with a tools array" };
  }
  return tools.length === 0
    ? { kind: "empty-tools", stage: "tools-list", tools: 0 }
    : { kind: "healthy", tools: tools.length };
}

export async function runHandshakeCheck(client: ClientName, ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow(`mcp.${client}.handshake`);
  const resolved = await resolveForDownstreamChecks(client, ctx.env);
  if (resolved.kind === "skip") return skipped(resolved.reason);

  const servers = serversObjectFor(resolved.config, client);
  const found = servers === null ? null : findServerEntry(servers, client);
  if (found === null) {
    return skipped(`no basic-memory entry is registered — reported by mcp.${client}.server-registered`);
  }

  const command = entryCommand(found.entry);
  const evidence: Record<string, EvidenceValue> = baseEvidence(client, resolved.path);
  if (command === null) {
    evidence.detail = "the registered entry is not a spawnable {command, args} structure";
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            `${CLIENT_DISPLAY_NAMES[client]} has a basic-memory entry that cannot be spawned as a command, so ` +
            "the client will fail to reach the server at session start.",
          evidence,
          fix: {
            kind: row.fixKind,
            description: `repair the basic-memory entry in ${resolved.path} to the canonical command`,
            restartHint: RESTART_HINTS[client],
          },
        },
      ],
    };
  }

  evidence.command = command.join(" ");
  const result = await ctx.env.spawn(command, {
    timeoutMs: ctx.options.timeoutMs,
    stdin: buildHandshakeStdin(),
  });
  const outcome = classifyHandshake(result);

  if (outcome.kind === "healthy") return { findings: [] };

  const stageEvidence: Record<string, EvidenceValue> = { ...evidence };
  if (outcome.stage !== undefined) stageEvidence.stage = outcome.stage;
  if (outcome.detail !== undefined) stageEvidence.detail = outcome.detail;
  if (outcome.kind === "timeout") stageEvidence.timeoutMs = ctx.options.timeoutMs;
  if (outcome.kind === "empty-tools") stageEvidence.tools = 0;

  const explanations: Record<HandshakeOutcome["kind"], string> = {
    healthy: "",
    timeout:
      `The configured server did not answer the MCP initialize within ${ctx.options.timeoutMs} ms, so ` +
      `${CLIENT_DISPLAY_NAMES[client]} sessions will hang or fail at startup — the doctor killed the process.`,
    spawn: `The configured command could not be spawned, so ${CLIENT_DISPLAY_NAMES[client]} cannot reach the server.`,
    crash: `The configured server crashed before completing the MCP handshake, so ${CLIENT_DISPLAY_NAMES[client]} sessions fail at startup.`,
    protocol:
      `The configured process answered but not in the MCP stdio protocol, so ${CLIENT_DISPLAY_NAMES[client]} ` +
      "cannot use it as a basic-memory server.",
    "empty-tools":
      `The server completed the MCP handshake but exposes no tools, so ${CLIENT_DISPLAY_NAMES[client]} ` +
      "connects yet cannot search or write notes.",
  };
  const titles: Record<HandshakeOutcome["kind"], string> = {
    healthy: "",
    timeout: row.title,
    spawn: row.title,
    crash: row.title,
    protocol: row.title,
    "empty-tools": `${CLIENT_DISPLAY_NAMES[client]}'s basic-memory server handshake succeeds but lists no tools`,
  };
  return {
    findings: [
      {
        checkId: row.id,
        severity: outcome.kind === "empty-tools" ? "warn" : row.severity,
        title: titles[outcome.kind],
        explanation: explanations[outcome.kind],
        evidence: stageEvidence,
        fix: {
          kind: row.fixKind,
          description:
            `command-level repair of the basic-memory entry in ${resolved.path} — run doctor again after any ` +
            "env.* fixes it reports",
          restartHint: RESTART_HINTS[client],
        },
      },
    ],
  };
}
