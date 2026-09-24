// The drift guard: compares an audit matrix against the registry's check
// declarations (spec D3 — the fixture is the registry's mirror). Pure values
// in, violations out — no imports of the registry itself, so tests can feed
// mutated matrix copies and synthetic registrations (the negative cases).

import type { AuditMatrix } from "./matrix.ts";

export type DriftKind =
  /** Matrix row with no registered check — a coverage gap invisible to users. */
  | "missing-check"
  /** Registered check with no matrix row — behavior outside the fixture. */
  | "unregistered-check"
  | "category-mismatch"
  | "severity-mismatch"
  | "fix-kind-mismatch";

export interface DriftViolation {
  kind: DriftKind;
  checkId: string;
  message: string;
}

/** The registry side of the comparison, structurally typed for test doubles. */
export interface RegisteredCheckSummary {
  id: string;
  category: string;
  /** The check's declared severity — the code's claim, not the matrix's. */
  severity: string;
  fixKind: string;
}

/**
 * Every way the two sides disagree, in matrix order then registration order.
 * An empty list means bidirectional agreement.
 */
export function matrixDriftViolations(
  matrix: AuditMatrix,
  registered: readonly RegisteredCheckSummary[],
): DriftViolation[] {
  const registeredById = new Map(registered.map((check) => [check.id, check]));
  const rowsById = new Map(matrix.checks.map((row) => [row.id, row]));
  const violations: DriftViolation[] = [];

  for (const row of matrix.checks) {
    const check = registeredById.get(row.id);
    if (check === undefined) {
      violations.push({
        kind: "missing-check",
        checkId: row.id,
        message: `matrix row "${row.id}" has no registered check`,
      });
      continue;
    }
    if (check.category !== row.category) {
      violations.push({
        kind: "category-mismatch",
        checkId: row.id,
        message: `check "${row.id}" declares category "${check.category}" but its matrix row says "${row.category}"`,
      });
    }
    if (check.severity !== row.severity) {
      violations.push({
        kind: "severity-mismatch",
        checkId: row.id,
        message: `check "${row.id}" declares severity "${check.severity}" but its matrix row says "${row.severity}"`,
      });
    }
    if (check.fixKind !== row.fixKind) {
      violations.push({
        kind: "fix-kind-mismatch",
        checkId: row.id,
        message: `check "${row.id}" declares fix kind "${check.fixKind}" but its matrix row says "${row.fixKind}"`,
      });
    }
  }

  for (const check of registered) {
    if (!rowsById.has(check.id)) {
      violations.push({
        kind: "unregistered-check",
        checkId: check.id,
        message: `registered check "${check.id}" has no audit-matrix row`,
      });
    }
  }

  return violations;
}

/** Throw with the full violation list — the shape CI fails with. */
export function assertMatrixAgreement(
  matrix: AuditMatrix,
  registered: readonly RegisteredCheckSummary[],
): void {
  const violations = matrixDriftViolations(matrix, registered);
  if (violations.length > 0) {
    throw new Error(
      `audit matrix / registry drift (${violations.length}):\n` +
        violations.map((violation) => `  - [${violation.kind}] ${violation.message}`).join("\n"),
    );
  }
}
