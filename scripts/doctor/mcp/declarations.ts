// Shared scaffolding for the mcp check family: matrix-row lookup (titles and
// ids are read from the fixture, never hardcoded — spec D3) and the skip
// result every downstream check returns when a client's state forbids running.

import { loadAuditMatrix, type AuditMatrixRow } from "../matrix.ts";
import type { CheckResult } from "../types.ts";

/** The fixture row a check is accountable to; a missing row is a wiring bug. */
export function matrixRow(id: string): AuditMatrixRow {
  const row = loadAuditMatrix().checks.find((candidate) => candidate.id === id);
  if (row === undefined) {
    throw new Error(`no audit-matrix row for check ${id} — the fixture and the mcp family disagree`);
  }
  return row;
}

/** A check that could not run, with the reason every report shows. */
export function skipped(reason: string): CheckResult {
  return { findings: [], skipped: { reason } };
}
