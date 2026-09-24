// Audit-matrix fixture tests: the shipped fixture parses, carries exactly the
// spec's 38 rows in the documented category partition, and every row's shape
// matches the spec table (D3). The broken-fixture negative test lives with the
// drift guard (drift.test.ts).

import { describe, expect, it } from "vitest";
import { CANONICAL_SERVER_COMMAND, loadAuditMatrix, parseAuditMatrix } from "./matrix.ts";

const matrix = loadAuditMatrix();

const STDIO_CLIENTS = ["claude-code", "claude-desktop", "cursor", "codex", "vscode"] as const;

/** The five per-client checks and their matrix-declared behavior, in fixture order. */
const STDIO_ROW_PATTERN: Array<readonly [string, string]> = [
  ["info", "none"],
  ["error", "manual"],
  ["error", "auto"],
  ["warn", "auto"],
  ["error", "manual"],
];

function countBy(values: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

describe("audit-matrix fixture", () => {
  it("loads and validates the shipped fixture", () => {
    expect(matrix.version).toBe(1);
  });

  it("has exactly 38 checks in the spec's category partition", () => {
    expect(matrix.checks).toHaveLength(38);
    expect(countBy(matrix.checks.map((row) => row.category))).toEqual({
      mcp: 26,
      store: 6,
      env: 4,
      sys: 2,
    });
  });

  it("ids are unique", () => {
    expect(new Set(matrix.checks.map((row) => row.id)).size).toBe(matrix.checks.length);
  });

  it("each of the five stdio clients carries exactly the spec's five checks", () => {
    for (const client of STDIO_CLIENTS) {
      const rows = matrix.checks.filter((row) => row.client === client);
      expect(rows.map((row) => row.id)).toEqual([
        `mcp.${client}.installed`,
        `mcp.${client}.config-parse`,
        `mcp.${client}.server-registered`,
        `mcp.${client}.command-canonical`,
        `mcp.${client}.handshake`,
      ]);
    }
  });

  it("each stdio client's rows carry the spec's severities and fix kinds in order", () => {
    for (const client of STDIO_CLIENTS) {
      const rows = matrix.checks.filter((row) => row.client === client);
      expect(rows.map((row) => [row.severity, row.fixKind])).toEqual(STDIO_ROW_PATTERN);
    }
  });

  it("pins the standalone rows to the spec's severity and fix kind", () => {
    const pinned: Record<string, readonly [string, string]> = {
      "mcp.chatgpt.endpoint": ["warn", "manual"],
      "store.present": ["error", "auto"],
      "store.frontmatter": ["warn", "auto"],
      "store.links": ["warn", "auto"],
      "store.schema": ["warn", "manual"],
      "store.orphans": ["info", "none"],
      "store.index": ["warn", "auto"],
      "env.uv": ["error", "auto"],
      "env.basic-memory": ["error", "auto"],
      "env.version": ["warn", "auto"],
      "env.path": ["warn", "manual"],
      "sys.disk": ["warn", "none"],
      "sys.network": ["warn", "none"],
    };
    for (const [id, [severity, fixKind]] of Object.entries(pinned)) {
      const row = matrix.checks.find((candidate) => candidate.id === id);
      expect(row, `matrix row for ${id}`).toBeDefined();
      expect(row?.severity, id).toBe(severity);
      expect(row?.fixKind, id).toBe(fixKind);
    }
  });

  it("carries the canonical command exactly on the rows whose fix needs it", () => {
    for (const row of matrix.checks) {
      if (row.id.endsWith(".server-registered") || row.id.endsWith(".command-canonical")) {
        expect(row.canonicalCommand, row.id).toBe(CANONICAL_SERVER_COMMAND);
      } else {
        expect(row.canonicalCommand, row.id).toBeUndefined();
      }
    }
  });

  it("keeps client ids off the non-mcp rows", () => {
    for (const row of matrix.checks) {
      if (row.category !== "mcp") expect(row.client, row.id).toBeUndefined();
    }
  });

  it("client ids match the configs/ template set", () => {
    const clients = new Set(
      matrix.checks.map((row) => row.client).filter((client) => client !== undefined),
    );
    expect([...clients].sort()).toEqual([...STDIO_CLIENTS, "chatgpt"].sort());
  });
});

describe("parseAuditMatrix", () => {
  it("rejects a non-object top level", () => {
    expect(() => parseAuditMatrix(null)).toThrow(/expected a JSON object/);
    expect(() => parseAuditMatrix([1, 2, 3])).toThrow(/expected a JSON object/);
    expect(() => parseAuditMatrix("nope")).toThrow(/expected a JSON object/);
  });

  it("rejects a matrix whose checks are not an array", () => {
    expect(() => parseAuditMatrix({ version: 1, checks: "all" })).toThrow(/"checks" must be an array/);
  });
});
