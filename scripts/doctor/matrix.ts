// The audit matrix — the fixture that drives the doctor's behavior (spec D3).
// One row per concrete check; severity and fix availability are DATA here, so
// the registry, reports, fix runner, and tests all read their expectations
// from this file instead of hardcoding them per check.
//
// The fixture ships as JSON next to this module and reaches the program as a
// module import (not fs), so the same statement loads it under tsx, vitest,
// and tsc. parseAuditMatrix is pure: values in, violations out.

import matrixJson from "./fixtures/audit-matrix.json";
import type { CheckCategory, FixKind, Severity } from "./types.ts";

/**
 * The one server command every stdio client must run, verbatim
 * (install.sh L18, configs/README.md). The repo-drift guard test pins
 * install.sh and every configs/ template against this constant.
 */
export const CANONICAL_SERVER_COMMAND = "uvx --prerelease=allow basic-memory mcp";

/** Schema version of the shipped fixture; bump only with a validator update. */
const SCHEMA_VERSION = 1;

export interface AuditMatrixRow {
  id: string;
  category: CheckCategory;
  /** Which MCP client the row belongs to; present on mcp rows only. */
  client?: string;
  title: string;
  severity: Severity;
  fixKind: FixKind;
  /**
   * The exact server command the row's fix inserts or rewrites to. Present
   * only on rows whose fix needs it (server-registered, command-canonical).
   */
  canonicalCommand?: string;
}

export interface AuditMatrix {
  version: number;
  checks: AuditMatrixRow[];
}

const CATEGORY_VALUES: readonly CheckCategory[] = ["mcp", "store", "env", "sys"];
const SEVERITY_VALUES: readonly Severity[] = ["error", "warn", "info"];
const FIX_KIND_VALUES: readonly FixKind[] = ["auto", "manual", "none"];

const ID_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;
const CLIENT_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const ALLOWED_ROW_FIELDS = new Set([
  "id",
  "category",
  "client",
  "title",
  "severity",
  "fixKind",
  "canonicalCommand",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate an unparsed matrix and return its typed form. Collects every
 * problem before throwing once, so a broken fixture reports all its faults
 * in one look instead of one per run.
 */
export function parseAuditMatrix(raw: unknown, source = "audit-matrix.json"): AuditMatrix {
  const problems: string[] = [];

  if (!isRecord(raw)) {
    throw new Error(`${source}: expected a JSON object at the top level`);
  }
  if (raw.version !== SCHEMA_VERSION) {
    problems.push(`unsupported schema version: ${JSON.stringify(raw.version)} (expected ${SCHEMA_VERSION})`);
  }
  if (!Array.isArray(raw.checks)) {
    throw new Error(`${source}: "checks" must be an array of check rows`);
  }

  const rows: AuditMatrixRow[] = [];
  const seenIds = new Set<string>();

  raw.checks.forEach((entry, index) => {
    const row = parseRow(entry, index, problems);
    if (row === null) return;
    if (seenIds.has(row.id)) {
      problems.push(`duplicate check id: "${row.id}"`);
    }
    seenIds.add(row.id);
    rows.push(row);
  });

  if (problems.length > 0) {
    throw new Error(
      `${source}: ${problems.length} problem(s):\n` +
        problems.map((problem) => `  - ${problem}`).join("\n"),
    );
  }
  return { version: SCHEMA_VERSION, checks: rows };
}

/** Parse one row, pushing problems onto the shared list; null when the row is unusable. */
function parseRow(entry: unknown, index: number, problems: string[]): AuditMatrixRow | null {
  const label = `checks[${index}]`;
  if (!isRecord(entry)) {
    problems.push(`${label}: expected an object`);
    return null;
  }

  let rowValid = true;
  for (const key of Object.keys(entry)) {
    if (!ALLOWED_ROW_FIELDS.has(key)) {
      problems.push(`${label}: unknown field "${key}"`);
      rowValid = false;
    }
  }

  const id = entry.id;
  const category = CATEGORY_VALUES.find((c) => c === entry.category);
  const severity = SEVERITY_VALUES.find((s) => s === entry.severity);
  const fixKind = FIX_KIND_VALUES.find((f) => f === entry.fixKind);
  const title = entry.title;
  const parsedTitle: string | null = typeof title === "string" && title.trim().length > 0 ? title : null;

  let parsedId: string | null = null;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    problems.push(`${label}: id "${JSON.stringify(id ?? null)}" must be a dotted lowercase id like "mcp.cursor.handshake"`);
    rowValid = false;
  } else {
    parsedId = id;
    if (category !== undefined && !id.startsWith(`${category}.`)) {
      problems.push(`${label}: id "${id}" does not start with its category prefix "${category}."`);
      rowValid = false;
    }
  }

  if (category === undefined) {
    problems.push(`${label}: unknown category ${JSON.stringify(entry.category)} (valid: ${CATEGORY_VALUES.join(", ")})`);
    rowValid = false;
  }

  let parsedClient: string | undefined;
  if (entry.client !== undefined) {
    if (typeof entry.client !== "string" || !CLIENT_PATTERN.test(entry.client)) {
      problems.push(`${label}: client must be a lowercase kebab-case id`);
      rowValid = false;
    } else {
      parsedClient = entry.client;
      if (category !== "mcp") {
        problems.push(`${label}: "client" is only valid on mcp rows (id: ${String(id)})`);
        rowValid = false;
      } else if (parsedId !== null && parsedId.split(".")[1] !== parsedClient) {
        problems.push(`${label}: client "${parsedClient}" does not match the id's client segment (${parsedId})`);
        rowValid = false;
      }
    }
  }

  if (typeof title !== "string" || title.trim().length === 0) {
    problems.push(`${label}: title must be a non-empty string`);
    rowValid = false;
  }

  if (severity === undefined) {
    problems.push(`${label}: unknown severity ${JSON.stringify(entry.severity)} (valid: ${SEVERITY_VALUES.join(", ")})`);
    rowValid = false;
  }
  if (fixKind === undefined) {
    problems.push(`${label}: unknown fix kind ${JSON.stringify(entry.fixKind)} (valid: ${FIX_KIND_VALUES.join(", ")})`);
    rowValid = false;
  }

  let parsedCanonicalCommand: string | undefined;
  if (entry.canonicalCommand !== undefined) {
    if (entry.canonicalCommand !== CANONICAL_SERVER_COMMAND) {
      problems.push(
        `${label}: canonicalCommand ${JSON.stringify(entry.canonicalCommand)} does not match the doctor's constant` +
          ` (${CANONICAL_SERVER_COMMAND})`,
      );
      rowValid = false;
    } else {
      parsedCanonicalCommand = entry.canonicalCommand;
    }
  }

  if (!rowValid || parsedId === null || category === undefined || severity === undefined || fixKind === undefined || parsedTitle === null) {
    return null;
  }
  const row: AuditMatrixRow = {
    id: parsedId,
    category,
    title: parsedTitle,
    severity,
    fixKind,
  };
  if (parsedClient !== undefined) row.client = parsedClient;
  if (parsedCanonicalCommand !== undefined) row.canonicalCommand = parsedCanonicalCommand;
  return row;
}

let cached: AuditMatrix | null = null;

/** Validate the shipped fixture and cache it; parsed once per process. */
export function loadAuditMatrix(): AuditMatrix {
  cached ??= parseAuditMatrix(matrixJson as unknown);
  return cached;
}

/**
 * The matrix row a check is accountable to. Check declarations read their
 * severity and fix kind from here instead of hardcoding them, so code and
 * fixture cannot disagree — the registration validator would throw.
 */
export function matrixRow(id: string): AuditMatrixRow {
  const row = loadAuditMatrix().checks.find((candidate) => candidate.id === id);
  if (row === undefined) {
    throw new Error(`no audit-matrix row for "${id}" — add it to fixtures/audit-matrix.json`);
  }
  return row;
}
