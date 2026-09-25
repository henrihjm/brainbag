// store.index — the basic-memory index agrees with the files on disk (matrix:
// "basic-memory CLI present but `basic-memory status` reports files not in the
// index"). Shells out through the Environment port (D5: timeout kill, never
// hang) and skips entirely when the CLI is absent — without it there is
// nothing to compare against and nothing to repair with.
//
// Output parsing is deliberately tolerant and declared here as a constant
// contract, mirroring spec A3: `status --json` is documented as the
// machine-readable form, but its exact schema is not published, so the
// accepted shapes are pinned by these tests rather than by package internals:
//   JSON: a top-level array of paths, or an object carrying one of the
//         UNSYNCED_KEYS — an array of paths/objects, or a bare count.
//   Text: lines naming unsynced/unindexed/out-of-sync files.
// A report with no unsynced signal is clean, not an error. Failures degrade
// to skipped-with-reason (fail-soft, per the network-check policy) — never to
// an invented finding.
//
// The fix runs `basic-memory sync`, the documented one-time sync that indexes
// local files. It is additive; `reset --reindex` also exists but drops
// database tables, which D2's no-destruction rule rules out.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckResult, EvidenceValue, Finding } from "../types.ts";
import { skipUnlessStorePresent, STORE_DISPLAY_ROOT } from "./paths.ts";

const ROW = matrixRow("store.index");

/** JSON keys that may carry out-of-sync files — declared contract, see above. */
const UNSYNCED_KEYS: readonly string[] = [
  "files_not_in_index",
  "not_indexed",
  "unindexed",
  "out_of_sync",
  "unsynced",
];

export interface ParsedStatus {
  /** Paths the CLI reported as not in the index (may be empty). */
  files: string[];
  /** Count-only report (no paths); null when the output carried no count. */
  count: number | null;
}

export const indexCheck: CheckDeclaration = {
  id: ROW.id,
  category: ROW.category,
  severity: ROW.severity,
  fixKind: ROW.fixKind,
  run: async ({ env, options }): Promise<CheckResult> => {
    const gate = await skipUnlessStorePresent(env);
    if (gate !== null) return gate;

    if ((await env.which("basic-memory")) === null) {
      return {
        findings: [],
        skipped: { reason: "basic-memory CLI not found — the index check needs the installed CLI" },
      };
    }

    const jsonRun = await env.spawn(["basic-memory", "status", "--json"], {
      timeoutMs: options.timeoutMs,
    });
    if (jsonRun.spawnError !== null || jsonRun.timedOut) {
      return spawnFailureSkip(" --json", jsonRun.spawnError, jsonRun.timedOut, options.timeoutMs);
    }
    if (jsonRun.code === 0) {
      // Parseable JSON is authoritative — a clean report means in sync.
      const parsed = parseStatusJson(jsonRun.stdout);
      if (parsed !== null) return findingsOrClean(parsed, null);
    }
    // Non-JSON output or a nonzero exit: an older CLI without --json support.
    const textRun = await env.spawn(["basic-memory", "status"], { timeoutMs: options.timeoutMs });
    if (textRun.spawnError !== null || textRun.timedOut) {
      return spawnFailureSkip("", textRun.spawnError, textRun.timedOut, options.timeoutMs);
    }
    if (textRun.code !== 0) {
      const detail = textRun.stderr.split("\n")[0]?.trim() || `exit ${textRun.code}`;
      return {
        findings: [],
        skipped: { reason: `basic-memory status failed (${detail}) — failing soft, not guessing` },
      };
    }
    const scanned = scanStatusText(textRun.stdout);
    return findingsOrClean(scanned, scanned.lines[0] ?? null);
  },
};

function spawnFailureSkip(
  flags: string,
  spawnError: string | null,
  timedOut: boolean,
  timeoutMs: number,
): CheckResult {
  const reason = timedOut
    ? `basic-memory status${flags} timed out after ${timeoutMs}ms — failing soft, not guessing`
    : `basic-memory status${flags} could not run (${spawnError ?? "unknown error"})`;
  return { findings: [], skipped: { reason } };
}

/** Route a parsed report to findings, or to a clean result when nothing is unsynced. */
function findingsOrClean(parsed: ParsedStatus, statusLine: number | null): CheckResult {
  if (parsed.files.length === 0 && (parsed.count === null || parsed.count === 0)) {
    return { findings: [] };
  }
  const first = parsed.files[0];
  // Evidence source is the status output, not a line in a note file — line 0
  // marks that (the convention the other store checks use for store-level
  // evidence). statusLine records where the text report named the file, when
  // it did.
  const evidence: Record<string, EvidenceValue> = first
    ? {
        path: displayStorePath(first),
        line: 0,
        ...(statusLine !== null ? { statusLine } : {}),
        files: parsed.files.join(", "),
        count: parsed.files.length,
      }
    : { path: STORE_DISPLAY_ROOT, line: 0, count: parsed.count ?? 0 };
  const finding: Finding = {
    checkId: ROW.id,
    severity: ROW.severity,
    title: ROW.title,
    explanation:
      "Files on disk are missing from the index — search_notes and read_note cannot see them until a sync indexes them.",
    evidence,
    fix: {
      kind: "auto",
      description: "Run `basic-memory sync` to index the files the index is missing",
      command: ["basic-memory", "sync"],
    },
  };
  return { findings: [finding] };
}

/** Prefix relative paths with the display root; absolute paths pass through. */
function displayStorePath(path: string): string {
  return path.startsWith("/") ? path : `${STORE_DISPLAY_ROOT}/${path}`;
}

/** Parse `status --json` output; null when it is not JSON the contract knows. */
export function parseStatusJson(stdout: string): ParsedStatus | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const files: string[] = [];
  const state: { count: number | null } = { count: null };
  collectUnsynced(parsed, files, state, new Set());
  return { files, count: state.count };
}

/** Walk JSON values, collecting paths and counts from keys the contract recognizes. */
function collectUnsynced(
  value: unknown,
  files: string[],
  state: { count: number | null },
  seenKeys: Set<string>,
): void {
  // Bare strings are paths when they arrive as array elements (the docs'
  // array-of-paths shape) — the only way recursion can hand one here.
  if (typeof value === "string") {
    files.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectUnsynced(entry, files, state, seenKeys);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, entry] of Object.entries(value)) {
    if (!UNSYNCED_KEYS.includes(key.toLowerCase())) {
      // Not a recognized key — still walk nested objects for a wrapped report.
      if (typeof entry === "object" && entry !== null) {
        collectUnsynced(entry, files, state, seenKeys);
      }
      continue;
    }
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (typeof entry === "number") {
      state.count = entry;
    } else if (typeof entry === "string") {
      files.push(entry);
    } else {
      collectUnsynced(entry, files, state, seenKeys);
    }
  }
}

/**
 * Text fallback: lines naming files that are not synced/indexed. Returns the
 * reported paths plus the 1-based status-output line each was named on.
 */
export function scanStatusText(stdout: string): ParsedStatus & { lines: number[] } {
  const files: string[] = [];
  const lines: number[] = [];
  const flagged = /not\s+synced|not\s+in\s+(the\s+)?index|unindexed|out\s+of\s+sync|pending\s+(sync|index)/i;
  const pathToken = /[\w@./\\-]+\.\w{1,8}/;
  stdout.split("\n").forEach((line, offset) => {
    if (!flagged.test(line)) return;
    const token = pathToken.exec(line)?.[0];
    if (token === undefined) return;
    files.push(token);
    lines.push(offset + 1);
  });
  return { files, count: files.length > 0 ? files.length : null, lines };
}
