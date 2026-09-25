// store.present — the store directory exists and is readable. The gate for
// every other store check: when this fires, they skip with a reason instead
// of piling on (spec: "missing store is one error, other store checks skip").
// The fix creates the directory only — never seeds it; seeding belongs to
// install.sh step 5 (spec D2: additive, no content generation).

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult } from "../types.ts";
import { STORE_DISPLAY_ROOT, storePresent, storeRoot } from "./paths.ts";

const ROW = matrixRow("store.present");

export const presentCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env }): Promise<CheckResult> => {
    if (await storePresent(env)) return { findings: [] };

    const root = storeRoot(env);
    const stat = await env.stat(root);
    const problem = stat.exists ? "unreadable" : "missing";
    return {
      findings: [
        {
          checkId: ROW.id,
          severity: "error",
          title: ROW.title,
          explanation:
            "Without the store directory every note is invisible to agents — nothing can be searched, read, or written.",
          // line 0 marks a store-level finding: there is no specific line to point at.
          evidence: { path: STORE_DISPLAY_ROOT, line: 0, problem },
          fix: {
            kind: "auto",
            description: `Create ${STORE_DISPLAY_ROOT} (empty — then run install.sh step 5 to seed it)`,
            command: ["mkdir", "-p", root],
          },
        },
      ],
    };
  },
};
