// The doctor's orchestration core: run selected checks against an injected
// Environment, isolate crashes, order findings, and derive the exit code
// (spec D6: 0 healthy · 1 any error finding · 2 warn/info only · 3 doctor failed).

import type {
  Check,
  CheckCategory,
  DoctorOptions,
  Environment,
  Finding,
  Severity,
} from "./types.ts";

export interface CheckCrash {
  checkId: string;
  message: string;
}

export interface SkippedCheck {
  checkId: string;
  reason: string;
}

export interface DoctorRunOutcome {
  findings: Finding[];
  skipped: SkippedCheck[];
  crashed: CheckCrash[];
}

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

export async function runDoctor(
  checks: readonly Check[],
  options: DoctorOptions,
  env: Environment,
): Promise<DoctorRunOutcome> {
  const findings: Finding[] = [];
  const skipped: SkippedCheck[] = [];
  const crashed: CheckCrash[] = [];

  for (const check of checks.filter((c) => isSelected(c, options))) {
    try {
      const result = await check.run({ env, options });
      findings.push(...result.findings);
      if (result.skipped !== undefined) {
        skipped.push({ checkId: check.id, reason: result.skipped.reason });
      }
    } catch (err) {
      // Crash isolation: one broken check degrades, never aborts the run.
      crashed.push({
        checkId: check.id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  findings.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    return bySeverity !== 0 ? bySeverity : a.checkId.localeCompare(b.checkId);
  });

  return { findings, skipped, crashed };
}

/** Exit code for a completed run (spec D6). A crashed check is a doctor failure, never a finding. */
export function exitCodeFor(outcome: DoctorRunOutcome): 0 | 1 | 2 | 3 {
  if (outcome.crashed.length > 0) return 3;
  if (outcome.findings.some((f) => f.severity === "error")) return 1;
  if (outcome.findings.length > 0) return 2;
  return 0;
}

function isSelected(check: Check, options: DoctorOptions): boolean {
  const categoryOk =
    options.categories === undefined ||
    options.categories.includes(check.category as CheckCategory);
  const checkOk = options.checks === undefined || options.checks.includes(check.id);
  return categoryOk && checkOk;
}
