// sys.disk — free space on the volume holding $HOME. Below 1 GiB, store
// writes, uv caches, and client installs can start failing in ways that
// look like unrelated bugs. Pure measurement: the doctor reports the number
// and offers no repair (matrix row: fix none).

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";

/** The matrix's threshold: warn under 1 GiB free. */
export const DISK_FREE_THRESHOLD_BYTES = 1024 ** 3;

export const diskCheck: CheckDeclaration = {
  id: "sys.disk",
  category: "sys",
  severity: "warn",
  fixKind: "none",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    const freeBytes = await ctx.env.diskFree(ctx.env.home);
    if (freeBytes === null) {
      return {
        findings: [],
        skipped: { reason: "could not determine free space on the volume holding $HOME" },
      };
    }
    if (freeBytes >= DISK_FREE_THRESHOLD_BYTES) return { findings: [] };
    const row = matrixRow("sys.disk");
    const gib = Math.round((freeBytes / DISK_FREE_THRESHOLD_BYTES) * 100) / 100;
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "the knowledge store, uv caches, and client installs all write to the home volume; when it runs low, writes start failing in ways that look like unrelated bugs.",
          evidence: { freeBytes, freeGiB: gib, thresholdGiB: 1 },
          fix: { kind: "none", description: "no repair — freeing space is a human call; the number above is the measurement" },
        },
      ],
    };
  },
};
