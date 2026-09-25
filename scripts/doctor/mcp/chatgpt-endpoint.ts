// mcp.chatgpt.endpoint (matrix: warn · manual) — the one non-stdio client.
//
// ChatGPT has no local config file to audit: it connects over HTTPS to
// basic-memory's hosted cloud service (configs/chatgpt.md). The doctor's only
// honest check is a HEAD probe of the documented endpoint within a 5 s
// budget. Unreachable is a warn, never an error (spec D5: the cloud path is
// not locally repairable, so it must not fail the run); offline skips the
// check entirely like every other network-dependent check.

import type { CheckContext, CheckResult, EvidenceValue } from "../types.ts";
import { matrixRow, skipped } from "./declarations.ts";

/** The hosted endpoint the configs/chatgpt.md template documents. */
export const CHATGPT_ENDPOINT = "https://cloud.basicmemory.com/mcp";

/** The probe budget the audit matrix fixes for this row (5 s). */
export const CHATGPT_PROBE_BUDGET_MS = 5000;

export async function runChatgptEndpointCheck(ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow("mcp.chatgpt.endpoint");
  if (ctx.options.noNetwork) {
    return skipped("network checks disabled (--no-network)");
  }

  const probe = await ctx.env.probeHttp(CHATGPT_ENDPOINT, CHATGPT_PROBE_BUDGET_MS);
  if (probe === "ok") return { findings: [] };
  if (probe === "offline") {
    return skipped(`could not reach the network at all, so ${CHATGPT_ENDPOINT} was not probed`);
  }

  // baseEvidence's ClientName parameter covers the five stdio clients only —
  // ChatGPT is deliberately outside that union (clients.ts), so its evidence
  // is built here instead of forcing a member that is not a local client.
  const evidence: Record<string, EvidenceValue> = { client: "chatgpt" };
  evidence.url = CHATGPT_ENDPOINT;
  evidence.probe = probe;
  evidence.budgetMs = CHATGPT_PROBE_BUDGET_MS;
  return {
    findings: [
      {
        checkId: row.id,
        severity: row.severity,
        title: row.title,
        explanation:
          "ChatGPT reaches basic-memory only through the hosted cloud service, and the endpoint is not answering — " +
          "ChatGPT connectors will fail until it is back. Nothing on this machine can fix that.",
        evidence,
        fix: {
          kind: row.fixKind,
          description:
            "the endpoint is hosted — verify the ChatGPT connector setup in configs/chatgpt.md " +
            "(https://docs.basicmemory.com/integrations/chatgpt/); there is no local repair",
        },
      },
    ],
  };
}
