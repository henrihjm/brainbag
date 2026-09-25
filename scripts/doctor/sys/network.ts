// sys.network — can this machine reach PyPI at all? Everything
// network-dependent in the doctor (version drift) degrades to
// skipped-with-reason when the answer is no, and this check warns
// fail-soft — never an error (spec D5). With --no-network the run opted out
// and the check skips up front instead.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";

/** The reachability probe: PyPI, HEAD, 5 s budget (matrix row sys.network). */
export const NETWORK_PROBE_URL = "https://pypi.org/";
export const NETWORK_PROBE_BUDGET_MS = 5_000;

export const networkCheck: CheckDeclaration = {
  id: "sys.network",
  category: "sys",
  severity: "warn",
  fixKind: "none",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    if (ctx.options.noNetwork) {
      return { findings: [], skipped: { reason: "network checks disabled (--no-network)" } };
    }
    const result = await ctx.env.probeHttp(NETWORK_PROBE_URL, NETWORK_PROBE_BUDGET_MS);
    if (result === "ok") return { findings: [] };
    const row = matrixRow("sys.network");
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "PyPI could not be reached within the probe budget; version-drift checks report skipped and package installs may fail until the network returns.",
          evidence: { endpoint: NETWORK_PROBE_URL, result },
          fix: { kind: "none", description: "no local repair — fail-soft by design; re-run once the network is back" },
        },
      ],
    };
  },
};
