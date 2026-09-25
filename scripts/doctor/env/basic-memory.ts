// env.basic-memory — uv must have basic-memory installed as a managed tool
// (install.sh step 2), so every uvx launch resolves predictably and upgrades
// stay on one path. Reads the same `uv tool list` output install.sh greps.
// Absence is an error with an install FixPlan; uv trouble is a skip — the
// env.uv check owns that finding.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";
import { readUvTools } from "./uv-tool-list.ts";

/** The install command, verbatim from install.sh step 2. */
export const BASIC_MEMORY_INSTALL_COMMAND = ["uv", "tool", "install", "basic-memory", "--prerelease=allow"];

export const basicMemoryCheck: CheckDeclaration = {
  id: "env.basic-memory",
  category: "env",
  severity: "error",
  fixKind: "auto",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    const tools = await readUvTools(ctx);
    if (!tools.ok) return { findings: [], skipped: { reason: tools.skipReason } };
    if (tools.entries.some((entry) => entry.name === "basic-memory")) return { findings: [] };
    const row = matrixRow("env.basic-memory");
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "uv is installed but basic-memory is not a managed uv tool, so every uvx launch resolves ad hoc or fails; install it once and upgrades stay predictable.",
          evidence: {
            uv: tools.uvPath,
            uvTools: tools.entries.map((entry) => entry.name).join(", "),
          },
          fix: {
            kind: "auto",
            description: "install basic-memory as a uv tool — the same command install.sh step 2 runs",
            command: [...BASIC_MEMORY_INSTALL_COMMAND],
          },
        },
      ],
    };
  },
};
