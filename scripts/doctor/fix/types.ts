// Fix runner data contracts (spec D2, "Fix runner invariants"). The runner
// consumes the FixPlans the checks emit and executes only the repairs the
// audit matrix marks "auto" — a manual or none fix never reaches an apply
// function here, whatever the finding claims.

import type { FixPlan } from "../types.ts";

/** A finding's repair, paired with its matrix row's fix kind. */
export interface FixCandidate {
  checkId: string;
  fix: FixPlan;
  /** The audit-matrix row's fixKind — the authority, not the finding's claim. */
  rowFixKind: "auto" | "manual" | "none";
}

/**
 * What happened when one candidate was applied. "already-satisfied" marks a
 * repair the world already reflects (canonical entry present, front matter
 * prepended, stub note exists) — nothing was written and nothing remains.
 */
export type FixValue =
  | { kind: "applied"; detail: string }
  | { kind: "already-satisfied"; detail: string }
  | { kind: "failed"; detail: string }
  | { kind: "needs-human"; detail: string };

/** One repair actually applied (or confirmed already satisfied) during a fix pass. */
export interface AppliedFix {
  checkId: string;
  /** The concrete action, e.g. "merged canonical entry (backup: ~/.cursor/mcp.json.bak-…)". */
  action: string;
  detail: string;
}

/** A repair that did not (fully) land — reported so the human knows what remains. */
export interface RemainingFix {
  checkId: string;
  detail: string;
}

export interface FixPassResult {
  applied: AppliedFix[];
  remaining: RemainingFix[];
}

/**
 * A fix that refused to apply: the world is not the shape the plan assumed
 * (config vanished mid-run, unparseable, command failed). Carries the
 * candidate's identity so the fix pass can route it to "remaining" instead
 * of crashing the run.
 */
export class FixFailure extends Error {}
