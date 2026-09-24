// Pure grouping for health findings: sections per check, worst severity
// first. The panel renders these; the future `brainbag doctor` CLI will reuse
// the checks themselves (server-side).
import type { HealthCheck, HealthFinding, Severity } from "./types";

export interface CheckMeta {
  label: string;
  /** One-line rule statement, per AGENTS.md hygiene conventions. */
  rule: string;
}

export const CHECK_META: Record<HealthCheck, CheckMeta> = {
  orphan: {
    label: "Orphaned notes",
    rule: "Notes without inbound links are hard to rediscover.",
  },
  broken_link: {
    label: "Broken links",
    rule: "Wikilinks should resolve to a real note.",
  },
  duplicate_permalink: {
    label: "Duplicate permalinks",
    rule: "Edit the existing note instead of duplicating a permalink.",
  },
  missing_frontmatter: {
    label: "Missing frontmatter",
    rule: "Notes need frontmatter for titles, permalinks, and tags.",
  },
  malformed_frontmatter: {
    label: "Malformed frontmatter",
    rule: "Frontmatter must be valid YAML so it can round-trip.",
  },
  stale: {
    label: "Stale notes",
    rule: "When a note contradicts reality, fix the note.",
  },
  secret_candidate: {
    label: "Possible secrets",
    rule: "Secrets, tokens, and credentials do not belong in memory.",
  },
};

export const SEVERITY_RANK: Record<Severity, number> = {
  high: 3,
  warning: 2,
  info: 1,
};

export interface HealthGroup {
  check: HealthCheck;
  label: string;
  rule: string;
  /** Worst severity within the group, used for ordering. */
  severity: Severity;
  findings: HealthFinding[];
}

/** Group findings by check, ordered worst-severity first, then by check name. */
export function groupFindings(findings: HealthFinding[]): HealthGroup[] {
  const groups = new Map<HealthCheck, HealthFinding[]>();
  for (const finding of findings) {
    const existing = groups.get(finding.check) ?? [];
    existing.push(finding);
    groups.set(finding.check, existing);
  }

  const result: HealthGroup[] = [];
  for (const [check, group] of groups) {
    const severity = group.reduce<Severity>(
      (worst, finding) => (SEVERITY_RANK[finding.severity] > SEVERITY_RANK[worst] ? finding.severity : worst),
      "info",
    );
    result.push({ check, ...CHECK_META[check], severity, findings: group });
  }
  return result.sort((a, b) => {
    const bySeverity = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (bySeverity !== 0) return bySeverity;
    return a.label.localeCompare(b.label);
  });
}
