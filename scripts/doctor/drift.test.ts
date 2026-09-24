// Bidirectional drift guard (spec D3): the audit-matrix fixture and the check
// registry must agree in both directions — every matrix row has a registered
// check, every registered check has a row, and category/severity/fix-kind
// claims match. Mutated matrix copies and contradicting registrations prove
// the guard has teeth (the negative cases), and a deliberately broken fixture
// copy in test data must fail the matrix parser with every problem named.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerDoctorChecks } from "./checks.ts";
import {
  assertMatrixAgreement,
  matrixDriftViolations,
  type RegisteredCheckSummary,
} from "./drift.ts";
import brokenMatrixJson from "./fixtures/audit-matrix.broken.json";
import { loadAuditMatrix, parseAuditMatrix, type AuditMatrix } from "./matrix.ts";
import { clearChecks, getEntries, registerCheck } from "./registry.ts";
import type { CheckCategory, FixKind, Severity } from "./types.ts";

function clone(matrix: AuditMatrix): AuditMatrix {
  return JSON.parse(JSON.stringify(matrix)) as AuditMatrix;
}

/** The registry side of the comparison: each check's own declaration. */
function registeredSummaries(): RegisteredCheckSummary[] {
  return getEntries().map((entry) => ({
    id: entry.check.id,
    category: entry.check.category,
    severity: entry.check.severity,
    fixKind: entry.check.fixKind,
  }));
}

function rowFor(matrix: AuditMatrix, id: string) {
  const row = matrix.checks.find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`test bug: no matrix row ${id}`);
  return row;
}

describe("live drift guard — shipped fixture vs the registration point", () => {
  afterEach(() => {
    clearChecks();
  });

  it("agrees in both directions with all 38 checks registered", () => {
    clearChecks();
    registerDoctorChecks();
    expect(registeredSummaries()).toHaveLength(38);
    expect(() => assertMatrixAgreement(loadAuditMatrix(), registeredSummaries())).not.toThrow();
  });

  it("registers exactly one check per matrix row, and nothing else", () => {
    clearChecks();
    registerDoctorChecks();
    const matrixIds = loadAuditMatrix()
      .checks.map((row) => row.id)
      .sort();
    const registeredIds = registeredSummaries()
      .map((summary) => summary.id)
      .sort();
    expect(registeredIds).toEqual(matrixIds);
  });
});

describe("negative — a mutated matrix copy fails the guard", () => {
  beforeEach(() => {
    clearChecks();
    registerDoctorChecks();
  });

  afterEach(() => {
    clearChecks();
  });

  function violationsAgainst(mutate: (matrix: AuditMatrix) => void) {
    const copy = clone(loadAuditMatrix());
    mutate(copy);
    return matrixDriftViolations(copy, registeredSummaries());
  }

  it("flags a matrix row without a registered check", () => {
    const violations = violationsAgainst((matrix) => {
      matrix.checks.push({
        id: "mcp.raindrop.installed",
        category: "mcp",
        title: "Raindrop not detected",
        severity: "info",
        fixKind: "none",
      });
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ kind: "missing-check", checkId: "mcp.raindrop.installed" });
  });

  it("flags a registered check without a matrix row", () => {
    const violations = violationsAgainst((matrix) => {
      matrix.checks = matrix.checks.filter((row) => row.id !== "store.orphans");
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({
      kind: "unregistered-check",
      checkId: "store.orphans",
    });
  });

  it("flags a severity mismatch", () => {
    const violations = violationsAgainst((matrix) => {
      rowFor(matrix, "env.uv").severity = "warn";
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ kind: "severity-mismatch", checkId: "env.uv" });
  });

  it("flags a fix-kind mismatch", () => {
    const violations = violationsAgainst((matrix) => {
      rowFor(matrix, "sys.disk").fixKind = "auto";
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ kind: "fix-kind-mismatch", checkId: "sys.disk" });
  });

  it("flags a category mismatch", () => {
    const violations = violationsAgainst((matrix) => {
      rowFor(matrix, "store.links").category = "mcp";
    });
    expect(violations).toHaveLength(1);
    expect(violations[0]).toMatchObject({ kind: "category-mismatch", checkId: "store.links" });
  });

  it("flags every planted drift at once, and nothing else", () => {
    const violations = violationsAgainst((matrix) => {
      matrix.checks.push({
        id: "mcp.raindrop.installed",
        category: "mcp",
        title: "Raindrop not detected",
        severity: "info",
        fixKind: "none",
      });
      matrix.checks = matrix.checks.filter((row) => row.id !== "store.orphans");
      rowFor(matrix, "env.uv").severity = "warn";
      rowFor(matrix, "sys.disk").fixKind = "auto";
    });
    expect(violations.map((violation) => violation.kind).sort()).toEqual([
      "fix-kind-mismatch",
      "missing-check",
      "severity-mismatch",
      "unregistered-check",
    ]);
  });
});

describe("negative — registration rejects declarations that contradict the matrix", () => {
  afterEach(() => {
    clearChecks();
  });

  function declaration(
    id: string,
    category: CheckCategory,
    severity: Severity,
    fixKind: FixKind,
  ) {
    return {
      id,
      category,
      severity,
      fixKind,
      run: async () => ({ findings: [] }),
    };
  }

  it("throws for an id outside the matrix", () => {
    expect(() =>
      registerCheck(declaration("mcp.raindrop.installed", "mcp", "info", "none")),
    ).toThrow(/no audit-matrix row/);
  });

  it("throws for a severity claim that contradicts its row", () => {
    expect(() => registerCheck(declaration("store.orphans", "store", "error", "none"))).toThrow(
      /severity .* does not match its matrix row/,
    );
  });

  it("throws for a fix-kind claim that contradicts its row", () => {
    expect(() => registerCheck(declaration("sys.disk", "sys", "warn", "auto"))).toThrow(
      /fix kind .* does not match its matrix row/,
    );
  });

  it("throws for a category that contradicts its row", () => {
    expect(() => registerCheck(declaration("store.links", "mcp", "warn", "auto"))).toThrow(
      /category .* does not match its matrix row/,
    );
  });

  it("throws on duplicate registration of the same id", () => {
    registerDoctorChecks();
    expect(() => registerDoctorChecks()).toThrow(/already registered/);
  });
});

describe("negative — a deliberately broken fixture copy fails the parser", () => {
  it("fails with every planted problem named", () => {
    let message = "";
    try {
      parseAuditMatrix(brokenMatrixJson as unknown, "audit-matrix.broken.json");
      expect.unreachable("the broken fixture copy must not parse");
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("audit-matrix.broken.json");
    for (const fragment of [
      "unsupported schema version",
      "title must be a non-empty string",
      'unknown severity "fatal"',
      "does not match the doctor's constant",
      'unknown fix kind "sometimes"',
      "does not start with its category prefix",
      'unknown field "fixkind"',
      'duplicate check id: "store.links"',
      'unknown category "tools"',
      '"client" is only valid on mcp rows',
      '"sysdisk"',
    ]) {
      expect(message, `expected the parser to name: ${fragment}`).toContain(fragment);
    }
  });
});
