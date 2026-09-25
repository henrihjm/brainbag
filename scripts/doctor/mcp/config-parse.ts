// mcp.<client>.config-parse (matrix: error · manual) — can the doctor (and
// therefore the client) read the config file at all?
//
// Three ways to fail, all error-severity: the file is missing though the
// client is installed, it exists but is unreadable, or it exists but is not
// valid JSON/TOML. Every downstream check (server-registered,
// command-canonical, handshake) skips on any of these — there is nothing to
// read behind them.

import { CLIENT_DISPLAY_NAMES, configFormat, type ClientName } from "../clients.ts";
import type { CheckContext, CheckResult, EvidenceValue } from "../types.ts";
import { detectClient, readClientConfig, requireConfigPath, type ConfigProblem } from "./config-state.ts";
import { matrixRow, skipped } from "./declarations.ts";

const EXPLANATIONS: Readonly<Record<ConfigProblem["kind"], (name: string, format: string) => string>> = {
  missing: (name) =>
    `${name} is installed but its MCP config file does not exist, so basic-memory cannot be registered in it ` +
    "and this client's agent sessions have no route to the knowledge store.",
  unreadable: (name) =>
    `${name}'s config file exists but cannot be read (permissions), so neither the client nor the doctor can ` +
    "see what is registered in it.",
  unparseable: (name, format) =>
    `${name}'s config file is not valid ${format}, so the client loads no server entries from it — including basic-memory.`,
};

export async function runConfigParseCheck(client: ClientName, ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow(`mcp.${client}.config-parse`);
  const detection = await detectClient(client, ctx.env);
  if (detection.status !== "installed") return skipped(detection.reason);

  const path = requireConfigPath(client, ctx.env);
  const read = await readClientConfig(client, ctx.env, path);
  if (!("problem" in read)) return { findings: [] };

  const problem = read.problem;
  const name = CLIENT_DISPLAY_NAMES[client];
  const format = configFormat(client);
  const evidence: Record<string, EvidenceValue> = { client, path, problem: problem.kind, format };
  if (problem.kind === "unparseable") {
    evidence.error = problem.message.slice(0, 200);
  }
  return {
    findings: [
      {
        checkId: row.id,
        severity: row.severity,
        title: row.title,
        explanation: EXPLANATIONS[problem.kind](name, format),
        evidence,
        fix: {
          kind: row.fixKind,
          description:
            `restore the config from configs/${client}.md — create the file if it is missing and paste the ` +
            "template block (the doctor never rewrites it behind --fix)",
        },
      },
    ],
  };
}
