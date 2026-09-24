import { describe, expect, it } from "vitest";
import { CHECK_META, groupFindings } from "./health";
import type { HealthFinding } from "./types";

const findings: HealthFinding[] = [
  { check: "orphan", severity: "info", path: "a.md", message: "orphan" },
  { check: "broken_link", severity: "warning", path: "b.md", message: "broken" },
  { check: "broken_link", severity: "info", path: "c.md", message: "broken 2" },
  { check: "secret_candidate", severity: "high", path: "d.md", message: "secret" },
];

describe("groupFindings", () => {
  it("groups by check and orders worst severity first", () => {
    const groups = groupFindings(findings);
    expect(groups.map((g) => g.check)).toEqual([
      "secret_candidate",
      "broken_link",
      "orphan",
    ]);
    expect(groups[1].findings).toHaveLength(2);
    expect(groups[1].severity).toBe("warning");
  });

  it("carries the rule text for each check", () => {
    const groups = groupFindings(findings);
    expect(groups[0].rule).toBe(CHECK_META.secret_candidate.rule);
  });

  it("returns an empty list for a healthy store", () => {
    expect(groupFindings([])).toEqual([]);
  });
});
