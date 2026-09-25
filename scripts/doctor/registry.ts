// Check registry — the single registration point (spec: "Check registry").
// One module per category (mcp/, store/, env/, sys/) declares its pure check
// functions here via checks.ts; the audit-matrix fixture is this registry's
// mirror, with a bidirectional drift test gating CI (spec D3).
//
// Registration validates every declaration against the matrix: an id outside
// the fixture, or a severity/fixKind claim that contradicts its row, throws
// at registration time — the earliest moment drift can be caught.

import { loadAuditMatrix, type AuditMatrixRow } from "./matrix.ts";
import type { Check, FixKind, Severity } from "./types.ts";

/**
 * What a check declares at registration. severity/fixKind are the code's
 * claim; the matrix row is the source of truth and must agree.
 */
export interface CheckDeclaration extends Check {
  severity: Severity;
  fixKind: FixKind;
}

/** A registered check plus the matrix row it is accountable to. */
export interface RegisteredEntry {
  check: CheckDeclaration;
  row: AuditMatrixRow;
}

const registered = new Map<string, RegisteredEntry>();

/** Register a check; contradicting the matrix is a wiring bug, not a runtime condition. */
export function registerCheck(check: CheckDeclaration): void {
  const row = loadAuditMatrix().checks.find((matrixRow) => matrixRow.id === check.id);
  if (row === undefined) {
    throw new Error(
      `registered check has no audit-matrix row: ${check.id} (add it to fixtures/audit-matrix.json)`,
    );
  }
  if (check.category !== row.category) {
    throw new Error(
      `check ${check.id}: category "${check.category}" does not match its matrix row ("${row.category}")`,
    );
  }
  if (check.severity !== row.severity) {
    throw new Error(
      `check ${check.id}: severity "${check.severity}" does not match its matrix row ("${row.severity}")`,
    );
  }
  if (check.fixKind !== row.fixKind) {
    throw new Error(
      `check ${check.id}: fix kind "${check.fixKind}" does not match its matrix row ("${row.fixKind}")`,
    );
  }
  if (registered.has(check.id)) {
    throw new Error(`check id already registered: ${check.id}`);
  }
  registered.set(check.id, { check, row });
}

export function getChecks(): readonly Check[] {
  return [...registered.values()].map((entry) => entry.check);
}

/** Registered checks paired with their matrix rows — for consumers reading severity/fixKind as data. */
export function getEntries(): readonly RegisteredEntry[] {
  return [...registered.values()];
}

/** Test seam: empty the registry between tests. */
export function clearChecks(): void {
  registered.clear();
}
