// JSON renderer unit tests — the machine contract (spec: "JSON output for
// scripting", D6): one object carrying generatedAt, platform, summary counts,
// findings with fix plans, skipped rows, and fixesApplied. Pure functions.

import { describe, expect, it } from "vitest";
import { buildJsonError, buildJsonReport, type ReportMeta } from "./report.ts";
import type { DoctorRunOutcome } from "./runner.ts";
import type { FixPassResult } from "./fix/types.ts";
import type { Finding, Severity } from "./types.ts";

const META: ReportMeta = { platformOs: "linux", home: "/home/henri", now: new Date("2026-09-25T00:00:00Z") };

function finding(checkId: string, severity: Severity, overrides: Partial<Finding> = {}): Finding {
  return {
    checkId,
    severity,
    title: `${checkId} title`,
    explanation: `${checkId} explanation`,
    evidence: { path: "/tmp/config", value: "drifted" },
    fix: { kind: "none", description: "no repair" },
    ...overrides,
  };
}

function outcome(overrides: Partial<DoctorRunOutcome> = {}): DoctorRunOutcome {
  return { findings: [], skipped: [], crashed: [], ...overrides };
}

describe("JSON error object", () => {
  it("wraps a message, and crashed checks when the run degraded", () => {
    expect(buildJsonError("bad flags")).toEqual({ error: { message: "bad flags" } });
    const degraded = buildJsonError("checks crashed", [{ checkId: "sys.disk", message: "boom" }]);
    expect(degraded).toEqual({
      error: { message: "checks crashed", crashedChecks: [{ checkId: "sys.disk", message: "boom" }] },
    });
  });
});

describe("JSON report shape", () => {
  it("maps findings with fix plans and zeros the summary on a healthy read-only run", () => {
    const report = buildJsonReport(outcome(), META);
    expect(report.generatedAt).toBe("2026-09-25T00:00:00.000Z");
    expect(report.platform).toEqual({ os: "linux", home: "/home/henri" });
    expect(report.summary).toEqual({ error: 0, warn: 0, info: 0, skipped: 0 });
    expect(report.findings).toEqual([]);
    expect(report.skipped).toEqual([]);
    expect(report.fixesApplied).toEqual([]);
    expect("fixesRemaining" in report).toBe(false);
  });

  it("carries summary counts, fix plans, skipped rows, and the fix-pass result", () => {
    const fixPass: FixPassResult = {
      applied: [{ checkId: "mcp.cursor.command-canonical", action: "merged canonical entry", detail: "merged" }],
      remaining: [{ checkId: "env.basic-memory", detail: "install failed" }],
    };
    const report = buildJsonReport(
      outcome({
        findings: [
          finding("mcp.cursor.command-canonical", "warn", {
            fix: {
              kind: "auto",
              description: "rewrite entry to canonical",
              command: ["uvx", "--prerelease=allow", "basic-memory", "mcp"],
              restartHint: "restart Cursor",
            },
          }),
          finding("env.uv", "error"),
        ],
        skipped: [{ checkId: "sys.network", reason: "offline" }],
      }),
      META,
      fixPass,
    );
    expect(report.summary).toEqual({ error: 1, warn: 1, info: 0, skipped: 1 });
    expect(report.findings[0]?.checkId).toBe("env.uv");
    expect(report.findings[0]?.fix.kind).toBe("none");
    expect(report.findings[1]?.fix.command).toEqual(["uvx", "--prerelease=allow", "basic-memory", "mcp"]);
    expect(report.findings[1]?.fix.restartHint).toBe("restart Cursor");
    expect(report.skipped).toEqual([{ checkId: "sys.network", reason: "offline" }]);
    expect(report.fixesApplied).toEqual([
      { checkId: "mcp.cursor.command-canonical", action: "merged canonical entry", detail: "merged" },
    ]);
    expect(report.fixesRemaining).toEqual([{ checkId: "env.basic-memory", detail: "install failed" }]);
  });

  it("preserves the runner's error → warn → info ordering in the findings array", () => {
    const report = buildJsonReport(
      outcome({
        findings: [
          finding("env.uv", "error"),
          finding("store.links", "warn"),
          finding("mcp.vscode.installed", "info"),
        ],
      }),
      META,
    );
    expect(report.findings.map((f) => f.severity)).toEqual(["error", "warn", "info"]);
  });
});
