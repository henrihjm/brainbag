// Health surface: findings grouped by check, worst severity first. Each group
// names the rule behind it and links to the AGENTS.md conventions the checks
// enforce; every finding jumps straight to its note.
"use client";

import { groupFindings } from "../lib/health";
import type { HealthFinding, Severity } from "../lib/types";

// The AGENTS.md hygiene conventions live at the repo root.
const AGENTS_MD_URL = "https://github.com/henrihjm/brainbag/blob/main/AGENTS.md";

interface HealthPanelProps {
  findings: HealthFinding[];
  onOpenNote: (path: string) => void;
}

export function HealthPanel({ findings, onOpenNote }: HealthPanelProps) {
  if (findings.length === 0) {
    return (
      <p className="text-sm text-neutral-500">
        No findings — the store looks healthy.
      </p>
    );
  }

  const groups = groupFindings(findings);

  return (
    <div className="space-y-8">
      <p className="text-sm text-neutral-500">
        Checks run on demand against the shared rules in{" "}
        <a
          href={AGENTS_MD_URL}
          className="underline underline-offset-2 hover:bg-neutral-50"
        >
          AGENTS.md
        </a>
        .
      </p>
      {groups.map((group) => (
        <section key={group.check} aria-labelledby={`health-${group.check}`}>
          <h3 id={`health-${group.check}`} className="text-sm font-semibold text-neutral-900">
            {group.label}{" "}
            <span className="font-normal text-neutral-500">({group.findings.length})</span>
          </h3>
          <p className="mt-1 text-sm text-neutral-500">
            {group.rule}{" "}
            <a
              href={AGENTS_MD_URL}
              className="underline underline-offset-2 hover:bg-neutral-50"
            >
              Why?
            </a>
          </p>
          <ul className="mt-3 divide-y divide-neutral-100 rounded-xl border border-neutral-200">
            {group.findings.map((finding, index) => (
              <li
                key={`${finding.path}-${index}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm"
              >
                <SeverityBadge severity={finding.severity} />
                <span className="min-w-0 flex-1">
                  {finding.message}
                  {finding.detail && (
                    <span className="ml-1 text-neutral-500">{finding.detail}</span>
                  )}
                  <span className="ml-2 font-mono text-xs text-neutral-500">
                    {finding.path}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onOpenNote(finding.path)}
                  className="rounded-md border border-neutral-300 px-2.5 py-1 text-xs font-medium hover:bg-neutral-50"
                >
                  Open note
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function SeverityBadge({ severity }: { severity: Severity }) {
  // White-minimal: severity is communicated by text weight and fill, not hue.
  const styles: Record<Severity, string> = {
    high: "bg-neutral-900 text-white",
    warning: "border border-neutral-900 text-neutral-900",
    info: "border border-neutral-300 text-neutral-500",
  };
  return (
    <span
      className={`inline-block w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-medium ${styles[severity]}`}
    >
      {severity}
    </span>
  );
}
