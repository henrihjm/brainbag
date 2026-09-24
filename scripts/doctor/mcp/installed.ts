// mcp.<client>.installed (matrix: info · none) — the family's gate check.
//
// A client that is not installed is a finding with severity info and no
// repair the doctor could apply; every other check for that client then
// returns skipped-with-reason (spec D7: an uninstalled client never fails).
// A detected client produces no finding at all — its config checks carry the
// verdicts.

import { CLIENT_DISPLAY_NAMES, type ClientName } from "../clients.ts";
import type { CheckContext, CheckResult, EvidenceValue } from "../types.ts";
import { detectClient } from "./config-state.ts";
import { matrixRow, skipped } from "./declarations.ts";

export async function runInstalledCheck(client: ClientName, ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow(`mcp.${client}.installed`);
  const detection = await detectClient(client, ctx.env);

  if (detection.status === "platform-unsupported") {
    return skipped(detection.reason);
  }
  if (detection.status === "installed") {
    return { findings: [] };
  }

  const name = CLIENT_DISPLAY_NAMES[client];
  const evidence: Record<string, EvidenceValue> = { client, platform: ctx.env.platform };
  return {
    findings: [
      {
        checkId: row.id,
        severity: row.severity,
        title: row.title,
        explanation:
          `Nothing on this machine matches ${name}'s config location or CLI, so there is nothing to ` +
          "audit for it — this is information, not a failure, and the other checks for this client are skipped.",
        evidence,
        fix: {
          kind: row.fixKind,
          description: `install ${name}, then register basic-memory from configs/${client}.md`,
        },
      },
    ],
  };
}
