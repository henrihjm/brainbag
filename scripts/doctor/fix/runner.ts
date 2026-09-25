// The fix runner — the mutation pass behind --fix (spec D2). Reads the
// findings a check pass produced, executes ONLY the repairs the audit matrix
// marks "auto", announces each action before running it, and returns what was
// applied and what remains. The CLI re-runs the affected checks afterwards;
// this module never re-checks on its own.
//
// Invariants (spec, "Fix runner invariants"):
//   - matrix rows are the authority — a finding whose row says manual/none is
//     never executed here, whatever its own fix.kind claims;
//   - every mutation goes through the Environment port;
//   - client configs merge (never replace) with a timestamped backup before
//     the first write per run; store writes are additive-only;
//   - a refused fix degrades to "remaining" — it never crashes the pass and
//     never disappears silently.

import type { AuditMatrixRow } from "../matrix.ts";
import type { DoctorOptions, Environment, Finding } from "../types.ts";
import { applyCommand } from "./apply-command.ts";
import { applyFileEdit, BackupLedger, timestampRunId } from "./apply-file-edit.ts";
import { FixFailure, type FixCandidate, type FixPassResult, type FixValue } from "./types.ts";

/** Progress lines the fix pass announces (one action before it runs, then its outcome). */
export type Announce = (line: string) => void;

/**
 * Apply the auto fixes for `findings`. `rows` is the audit matrix — the
 * authority on which findings' fixes may execute. One BackupLedger spans the
 * whole pass, so a file written twice in one run (two findings, one file) is
 * backed up once, before its first write.
 */
export async function runFixPass(
  findings: readonly Finding[],
  rows: readonly AuditMatrixRow[],
  options: DoctorOptions,
  env: Environment,
  announce: Announce,
  runId: string = timestampRunId(),
): Promise<FixPassResult> {
  const result: FixPassResult = { applied: [], remaining: [] };
  const ledger = new BackupLedger(runId);

  for (const candidate of candidatesFor(findings, rows)) {
    // Announce BEFORE running — the action line is the promise, not the receipt.
    announce(`fix ${candidate.checkId}: ${candidate.fix.description}`);
    const { value, action } = await applyCandidate(candidate, options, env, ledger);
    if (value.kind === "applied") {
      result.applied.push({
        checkId: candidate.checkId,
        action: action ?? candidate.fix.description,
        detail: candidate.fix.description,
      });
    } else if (value.kind === "already-satisfied") {
      // The repair already holds — nothing written, nothing remaining.
    } else {
      result.remaining.push({ checkId: candidate.checkId, detail: value.detail });
    }
    announce(`  → ${outcomeLine(value)}`);
  }

  return result;
}

/** Findings whose MATRIX row authorizes an auto fix — the only executable set. */
export function candidatesFor(findings: readonly Finding[], rows: readonly AuditMatrixRow[]): FixCandidate[] {
  const fixKindByRow = new Map(rows.map((row) => [row.id, row.fixKind]));
  const candidates: FixCandidate[] = [];
  for (const finding of findings) {
    const rowFixKind = fixKindByRow.get(finding.checkId);
    if (rowFixKind !== "auto" || finding.fix.kind !== "auto") continue;
    candidates.push({ checkId: finding.checkId, fix: finding.fix, rowFixKind });
  }
  return candidates;
}

/**
 * Findings whose repair is a manual instruction — the report renders their
 * fix.description as the instruction. A finding whose matrix row disagrees
 * with its own fix.kind is not listed: the row is the authority (D3).
 */
export function manualFixIds(findings: readonly Finding[], rows: readonly AuditMatrixRow[]): string[] {
  const fixKindByRow = new Map(rows.map((row) => [row.id, row.fixKind]));
  return findings
    .filter((finding) => finding.fix.kind === "manual" && fixKindByRow.get(finding.checkId) === "manual")
    .map((finding) => finding.checkId);
}

/** Apply one candidate; every failure mode becomes a FixValue, never a throw. */
async function applyCandidate(
  candidate: FixCandidate,
  options: DoctorOptions,
  env: Environment,
  ledger: BackupLedger,
): Promise<{ value: FixValue; action?: string }> {
  try {
    if (candidate.fix.fileEdit !== undefined) {
      const outcome = await applyFileEdit(candidate.fix.fileEdit, env, ledger);
      return { value: outcome.value, action: outcome.action };
    }
    if (candidate.fix.command !== undefined) {
      const outcome = await applyCommand(candidate.fix.command, env, options.timeoutMs);
      return { value: { kind: "applied", detail: outcome.action }, action: outcome.action };
    }
    return { value: { kind: "needs-human", detail: "the auto fix names no executable action" } };
  } catch (err) {
    if (err instanceof FixFailure) {
      return { value: { kind: "failed", detail: err.message } };
    }
    // A non-FixFailure escape (a port throwing raw) is still one candidate's
    // failure — routed to remaining, never allowed to abort the pass.
    return { value: { kind: "failed", detail: err instanceof Error ? err.message : String(err) } };
  }
}

function outcomeLine(value: FixValue): string {
  switch (value.kind) {
    case "applied":
      return `applied — ${value.detail}`;
    case "already-satisfied":
      return `already satisfied — ${value.detail}`;
    case "failed":
      return `FAILED — ${value.detail}`;
    case "needs-human":
      return `needs a human — ${value.detail}`;
  }
}
