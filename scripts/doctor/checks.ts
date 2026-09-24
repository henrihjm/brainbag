// THE registration point (spec: "one registration point"). Wires every
// audit-matrix row into the registry, so the CLI's surface matches the
// fixture from the moment this module is imported.
//
// Check families (mcp/, store/, env/, sys/) land in later Doctor v2 waves:
// each adds its real check to the `implemented` map below, keyed by row id.
// A key outside the matrix fails registration, so the fixture stays the
// mirror. Rows without an implementation register as honest
// skipped-with-reason stubs — visible in every report, never fake findings.

import { basicMemoryCheck } from "./env/basic-memory.ts";
import { pathCheck } from "./env/path.ts";
import { envUvCheck } from "./env/uv.ts";
import { versionCheck } from "./env/version.ts";
import { loadAuditMatrix, matrixRow, type AuditMatrixRow } from "./matrix.ts";
import { mcpCheckDeclarations } from "./mcp/index.ts";
import { registerCheck, type CheckDeclaration } from "./registry.ts";
import { diskCheck } from "./sys/disk.ts";
import { networkCheck } from "./sys/network.ts";
import type { Check, CheckResult } from "./types.ts";
import { presentCheck } from "./store/present.ts";
import { frontmatterCheck } from "./store/frontmatter.ts";
import { linksCheck } from "./store/links.ts";
import { schemaCheck } from "./store/schema.ts";
import { orphansCheck } from "./store/orphans.ts";
import { indexCheck } from "./store/index.ts";

/** Real checks by matrix row id; family waves replace stubs here. */
function declaration(check: Check): CheckDeclaration {
  // Severity/fixKind claims read FROM the matrix row via matrixRow(); the
  // registry re-verifies them at registration, so code and fixture cannot
  // drift apart silently (D3).
  const row = matrixRow(check.id);
  return { ...check, severity: row.severity, fixKind: row.fixKind };
}

const implemented = new Map<string, CheckDeclaration>([
  ...mcpCheckDeclarations().map((d) => [d.id, d] as const),
  [presentCheck.id, presentCheck],
  [frontmatterCheck.id, frontmatterCheck],
  [linksCheck.id, linksCheck],
  [schemaCheck.id, schemaCheck],
  [orphansCheck.id, orphansCheck],
  [indexCheck.id, indexCheck],
  ["env.uv", declaration(envUvCheck)],
  ["env.basic-memory", declaration(basicMemoryCheck)],
  ["env.version", declaration(versionCheck)],
  ["env.path", declaration(pathCheck)],
  ["sys.disk", declaration(diskCheck)],
  ["sys.network", declaration(networkCheck)],
]);

/** Stand-in for a row whose family wave has not landed: skipped, never fake findings. */
function notImplemented(row: AuditMatrixRow): CheckDeclaration {
  return {
    id: row.id,
    category: row.category,
    severity: row.severity,
    fixKind: row.fixKind,
    run: async (): Promise<CheckResult> => ({
      findings: [],
      skipped: { reason: "not yet implemented — Doctor v2 wave pending" },
    }),
  };
}

/** Register every matrix row: the real check where implemented, a stub otherwise. */
export function registerDoctorChecks(matrix = loadAuditMatrix()): void {
  for (const row of matrix.checks) {
    registerCheck(implemented.get(row.id) ?? notImplemented(row));
  }
}

registerDoctorChecks();
