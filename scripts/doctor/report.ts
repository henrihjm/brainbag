// Report renderers, both pure: one human report grouped by category, one JSON
// object matching the spec's documented shape. With --json the CLI writes ONLY
// the JSON object to stdout — all human output moves to stderr (spec D6).

import type { CheckCategory, EvidenceValue, Finding, Severity } from "./types.ts";
import type { CheckCrash, DoctorRunOutcome } from "./runner.ts";
import type { FixPassResult } from "./fix/types.ts";

const CATEGORY_ORDER: readonly CheckCategory[] = ["mcp", "store", "env", "sys"];

const SEVERITY_MARKS: Record<string, string> = { error: "✖", warn: "▲", info: "·" };

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 };

/**
 * The reports own the ordering contract (spec: findings ordered error → warn
 * → info). The runner pre-sorts, but the guarantee must hold at the reporting
 * boundary whatever produced the outcome — stable on ties, checkId breaking.
 */
function orderBySeverity(findings: readonly Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.checkId.localeCompare(b.checkId),
  );
}

function categoryOf(checkId: string): string {
  return checkId.slice(0, Math.max(0, checkId.indexOf(".")));
}

export interface ReportMeta {
  platformOs: string;
  home: string;
  /**
   * Categories in scope for this run (--category); undefined = all four.
   * Every in-scope category gets a section — a clean one says "all clear" —
   * so the report shows what was audited, not only what broke (spec: healthy
   * state renders a per-category green summary, and skipped rows stay
   * visible so "nothing to see here" is distinguishable from "not checked").
   */
  categories?: readonly CheckCategory[];
  now?: Date;
}

// ---------------------------------------------------------------------------
// JSON — the contract scriptable consumers read (spec: "JSON output for scripting")
// ---------------------------------------------------------------------------

export interface JsonReport {
  generatedAt: string;
  platform: { os: string; home: string };
  summary: { error: number; warn: number; info: number; skipped: number };
  findings: Array<{
    checkId: string;
    severity: string;
    title: string;
    explanation: string;
    evidence: Record<string, EvidenceValue>;
    fix: {
      kind: string;
      description: string;
      command?: string[];
      fileEdit?: unknown;
      restartHint?: string;
    };
  }>;
  /** Skipped-with-reason rows — "nothing to see here" vs "not checked" (spec: states a run can land in). */
  skipped: Array<{ checkId: string; reason: string }>;
  /** Repairs the fix pass applied or confirmed already satisfied — [] on a read-only run. */
  fixesApplied: Array<{ checkId: string; action: string; detail: string }>;
  /**
   * Repairs that did not land (failed command, refused edit) — present only on
   * --fix runs; on them, this is "what remains" beyond the re-run findings.
   */
  fixesRemaining?: Array<{ checkId: string; detail: string }>;
}

export function buildJsonReport(outcome: DoctorRunOutcome, meta: ReportMeta, fixPass?: FixPassResult): JsonReport {
  const findings = orderBySeverity(outcome.findings);
  const summary = { error: 0, warn: 0, info: 0, skipped: outcome.skipped.length };
  for (const finding of findings) summary[finding.severity] += 1;
  return {
    generatedAt: (meta.now ?? new Date()).toISOString(),
    platform: { os: meta.platformOs, home: meta.home },
    summary,
    findings: findings.map((f) => ({
      checkId: f.checkId,
      severity: f.severity,
      title: f.title,
      explanation: f.explanation,
      evidence: f.evidence,
      fix: f.fix,
    })),
    skipped: outcome.skipped,
    fixesApplied: fixPass?.applied ?? [],
    ...(fixPass !== undefined ? { fixesRemaining: fixPass.remaining } : {}),
  };
}

export interface JsonError {
  error: { message: string; crashedChecks?: Array<{ checkId: string; message: string }> };
}

export function buildJsonError(message: string, crashed: readonly CheckCrash[] = []): JsonError {
  return {
    error: crashed.length === 0 ? { message } : { message, crashedChecks: [...crashed] },
  };
}

// ---------------------------------------------------------------------------
// Human — grouped by category, findings ordered error → warn → info
// ---------------------------------------------------------------------------

export function renderHumanReport(outcome: DoctorRunOutcome, meta: ReportMeta, fixPass?: FixPassResult): string {
  const lines: string[] = [];
  lines.push("doctor — brainbag environment audit");
  lines.push(`platform: ${meta.platformOs} · home: ${meta.home}`);
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of outcome.findings) counts[f.severity] += 1;
  lines.push(
    `summary: ${counts.error} error · ${counts.warn} warn · ${counts.info} info · ` +
      `${outcome.skipped.length} skipped · ${outcome.crashed.length} crashed`,
  );

  const ordered = orderBySeverity(outcome.findings);
  const scope = meta.categories ?? CATEGORY_ORDER;
  for (const category of CATEGORY_ORDER) {
    if (!scope.includes(category)) continue;
    const categoryFindings = ordered.filter((f) => categoryOf(f.checkId) === category);
    const categorySkipped = outcome.skipped.filter((s) => categoryOf(s.checkId) === category);
    lines.push("");
    const headerParts = [`${categoryFindings.length} finding(s)`];
    if (categorySkipped.length > 0) headerParts.push(`${categorySkipped.length} skipped`);
    lines.push(`${category} — ${headerParts.join(" · ")}`);
    for (const finding of categoryFindings) {
      lines.push(...renderFinding(finding));
    }
    for (const skip of categorySkipped) {
      lines.push(`  - ${SEVERITY_MARKS.info} ${skip.checkId}: skipped — ${skip.reason}`);
    }
    if (categoryFindings.length === 0 && categorySkipped.length === 0) {
      lines.push(`  ${SEVERITY_MARKS.info} all clear`);
    }
  }

  // Checks whose category prefix is unknown still deserve visibility.
  const known = (id: string) => CATEGORY_ORDER.includes(categoryOf(id) as CheckCategory);
  const unknownFindings = outcome.findings.filter((f) => !known(f.checkId));
  const unknownSkipped = outcome.skipped.filter((s) => !known(s.checkId));
  if (unknownFindings.length > 0 || unknownSkipped.length > 0) {
    lines.push("");
    lines.push("other — findings outside known categories");
    for (const finding of unknownFindings) lines.push(...renderFinding(finding));
    for (const skip of unknownSkipped) {
      lines.push(`  - ${SEVERITY_MARKS.info} ${skip.checkId}: skipped — ${skip.reason}`);
    }
  }

  if (outcome.crashed.length > 0) {
    lines.push("");
    for (const crash of outcome.crashed) {
      lines.push(`✖ doctor failure — check ${crash.checkId} crashed: ${crash.message}`);
    }
    lines.push("  the run degraded (other checks completed); this is a doctor bug, not a finding");
  }

  if (outcome.findings.length === 0 && outcome.crashed.length === 0) {
    lines.push("");
    lines.push("no findings — environment looks healthy");
  }

  lines.push(...renderFixPassSection(fixPass));

  return lines.join("\n");
}

/** The --fix transcript and what remains; absent on a read-only run. */
function renderFixPassSection(fixPass: FixPassResult | undefined): string[] {
  if (fixPass === undefined) return [];
  const lines: string[] = [];
  lines.push("");
  lines.push(`fix pass — ${fixPass.applied.length} repair(s) applied, ${fixPass.remaining.length} not applied`);
  for (const applied of fixPass.applied) {
    lines.push(`  + ${applied.checkId}: ${applied.action}`);
  }
  for (const remaining of fixPass.remaining) {
    lines.push(`  ✖ ${remaining.checkId}: not applied — ${remaining.detail}`);
  }
  if (fixPass.remaining.length > 0) {
    lines.push("  manual and unapplied repairs are listed with their findings above");
  }
  return lines;
}

function renderFinding(finding: Finding): string[] {
  const mark = SEVERITY_MARKS[finding.severity] ?? "·";
  const lines = [
    `  - ${mark} ${finding.severity.toUpperCase()} ${finding.checkId}: ${finding.title}`,
    `      why: ${finding.explanation}`,
  ];
  const evidence = Object.entries(finding.evidence);
  if (evidence.length > 0) {
    lines.push(`      evidence: ${evidence.map(([k, v]) => `${k}=${String(v)}`).join(", ")}`);
  }
  const repair =
    finding.fix.kind === "auto"
      ? `auto-fix: ${finding.fix.description}`
      : finding.fix.kind === "manual"
        ? `manual repair: ${finding.fix.description}`
        : "no repair available";
  lines.push(`      ${repair}`);
  if (finding.fix.restartHint !== undefined) {
    lines.push(`      note: ${finding.fix.restartHint}`);
  }
  return lines;
}

/** Human one-liner for stderr under --json (stdout stays pure JSON, spec D6). */
export function renderStderrSummary(outcome: DoctorRunOutcome): string {
  const counts = { error: 0, warn: 0, info: 0 };
  for (const f of outcome.findings) counts[f.severity] += 1;
  return (
    `doctor: ${counts.error} error · ${counts.warn} warn · ${counts.info} info · ` +
    `${outcome.skipped.length} skipped${outcome.crashed.length > 0 ? ` · ${outcome.crashed.length} CRASHED` : ""}`
  );
}
