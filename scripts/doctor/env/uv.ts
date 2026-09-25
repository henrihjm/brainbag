// env.uv — uv must be reachable on PATH (the Node adapter's which() covers
// ~/.local/bin, where install.sh step 1 lands fresh installs). Without uv
// nothing in the stack can start: every client launches the basic-memory
// server through uvx. The finding carries the official installer as a
// FixPlan — this wave emits plans only; the fix runner executes them.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";

/**
 * The official installer, exactly as install.sh step 1 runs it
 * (https://astral.sh/uv) — idempotent, like every install.sh step.
 */
export const UV_INSTALL_COMMAND = ["sh", "-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"];

export const envUvCheck: CheckDeclaration = {
  id: "env.uv",
  category: "env",
  severity: "error",
  fixKind: "auto",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    const uvPath = await ctx.env.which("uv");
    if (uvPath !== null) return { findings: [] };
    const uvxPath = await ctx.env.which("uvx");
    const row = matrixRow("env.uv");
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "uv and uvx are how every client launches the basic-memory server; until they are on PATH, nothing in the stack can start.",
          evidence: { uv: uvPath, uvx: uvxPath },
          fix: {
            kind: "auto",
            description: "run the official uv installer — the same step install.sh runs first",
            command: [...UV_INSTALL_COMMAND],
          },
        },
      ],
    };
  },
};
