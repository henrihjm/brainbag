// Renderer unit tests — the human report's spec contract (CLI contract, D6):
// grouped by category, findings ordered error → warn → info, every finding
// carrying explanation, evidence, and a repair (or an explicit "none"), plus
// first-class skipped rows and per-category green summaries. Pure functions —
// no spawning, no fixtures (D4).

import { describe, expect, it } from "vitest";
import { renderHumanReport, renderStderrSummary, type ReportMeta } from "./report.ts";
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

describe("human report — grouping and ordering", () => {
  it("groups findings under their category sections and orders error → warn → info within each", () => {
    const report = renderHumanReport(
      outcome({
        findings: [
          finding("mcp.vscode.handshake", "info"),
          finding("mcp.cursor.config-parse", "error"),
          finding("mcp.cursor.command-canonical", "warn"),
        ],
      }),
      META,
    );
    const cursorIndex = report.indexOf("mcp — 3 finding(s)");
    const errorIndex = report.indexOf("ERROR mcp.cursor.config-parse");
    const warnIndex = report.indexOf("WARN mcp.cursor.command-canonical");
    const infoIndex = report.indexOf("INFO mcp.vscode.handshake");
    expect(cursorIndex).toBeGreaterThan(-1);
    expect(errorIndex).toBeLessThan(warnIndex);
    expect(warnIndex).toBeLessThan(infoIndex);
  });

  it("orders the category sections mcp → store → env → sys", () => {
    const report = renderHumanReport(
      outcome({
        findings: [finding("sys.disk", "warn"), finding("store.links", "warn"), finding("env.uv", "error")],
      }),
      META,
    );
    const mcpIndex = report.indexOf("mcp —");
    const storeIndex = report.indexOf("store —");
    const envIndex = report.indexOf("env —");
    const sysIndex = report.indexOf("sys —");
    expect(mcpIndex).toBeGreaterThan(-1);
    expect(mcpIndex).toBeLessThan(storeIndex);
    expect(storeIndex).toBeLessThan(envIndex);
    expect(envIndex).toBeLessThan(sysIndex);
  });
});

describe("human report — finding payload", () => {
  it("renders explanation, evidence, and the repair for every finding", () => {
    const report = renderHumanReport(
      outcome({ findings: [finding("store.links", "warn")] }),
      META,
    );
    expect(report).toContain("WARN store.links: store.links title");
    expect(report).toContain("why: store.links explanation");
    expect(report).toContain("evidence: path=/tmp/config, value=drifted");
    expect(report).toContain("no repair available");
  });

  it("labels auto and manual repairs distinctly and surfaces restart hints", () => {
    const report = renderHumanReport(
      outcome({
        findings: [
          finding("mcp.cursor.command-canonical", "warn", {
            fix: { kind: "auto", description: "rewrite entry to canonical", restartHint: "restart Cursor" },
          }),
          finding("mcp.codex.config-parse", "error", {
            fix: { kind: "manual", description: "restore from configs/codex.md" },
          }),
        ],
      }),
      META,
    );
    expect(report).toContain("auto-fix: rewrite entry to canonical");
    expect(report).toContain("note: restart Cursor");
    expect(report).toContain("manual repair: restore from configs/codex.md");
  });
});

describe("human report — skipped rows and coverage", () => {
  it("prints skipped rows with their reasons inside their category", () => {
    const report = renderHumanReport(
      outcome({
        skipped: [{ checkId: "mcp.claude-desktop.installed", reason: "no documented config path on Linux" }],
      }),
      META,
    );
    expect(report).toContain("mcp — 0 finding(s) · 1 skipped");
    expect(report).toContain("mcp.claude-desktop.installed: skipped — no documented config path on Linux");
  });

  it("marks clean categories all clear so coverage stays visible", () => {
    const report = renderHumanReport(outcome({ skipped: [{ checkId: "store.index", reason: "CLI absent" }] }), META);
    expect(report).toContain("env — 0 finding(s)\n  · all clear");
    expect(report).toContain("sys — 0 finding(s)\n  · all clear");
  });

  it("renders only the in-scope categories when the run was scoped", () => {
    const report = renderHumanReport(outcome(), { ...META, categories: ["store"] });
    expect(report).toContain("store — 0 finding(s)\n  · all clear");
    expect(report).not.toContain("mcp —");
    expect(report).not.toContain("env —");
    expect(report).not.toContain("sys —");
  });
});

describe("human report — run states", () => {
  it("healthy run: summary, no findings, and no stale scaffold note", () => {
    const report = renderHumanReport(outcome(), META);
    expect(report).toContain("doctor — brainbag environment audit");
    expect(report).toContain("platform: linux · home: /home/henri");
    expect(report).toContain("summary: 0 error · 0 warn · 0 info · 0 skipped · 0 crashed");
    expect(report).toContain("no findings — environment looks healthy");
    expect(report).not.toContain("scaffold");
  });

  it("crashed checks render as doctor failure, distinct from findings", () => {
    const report = renderHumanReport(
      outcome({ crashed: [{ checkId: "mcp.cursor.handshake", message: "spawn exploded" }] }),
      META,
    );
    expect(report).toContain("doctor failure — check mcp.cursor.handshake crashed: spawn exploded");
    expect(report).toContain("this is a doctor bug, not a finding");
  });

  it("renders the fix-pass transcript with applied and remaining repairs", () => {
    const fixPass: FixPassResult = {
      applied: [{ checkId: "store.present", action: "ran: mkdir -p /home/henri/basic-memory", detail: "created" }],
      remaining: [{ checkId: "env.basic-memory", detail: "install command failed" }],
    };
    const report = renderHumanReport(outcome(), META, fixPass);
    expect(report).toContain("fix pass — 1 repair(s) applied, 1 not applied");
    expect(report).toContain("+ store.present: ran: mkdir -p /home/henri/basic-memory");
    expect(report).toContain("✖ env.basic-memory: not applied — install command failed");
  });
});

describe("stderr one-liner under --json", () => {
  it("carries counts and crash markers, and nothing JSON-shaped", () => {
    const summary = renderStderrSummary(
      outcome({
        findings: [finding("env.uv", "error"), finding("store.links", "warn")],
        skipped: [{ checkId: "sys.network", reason: "offline" }],
        crashed: [{ checkId: "mcp.cursor.handshake", message: "boom" }],
      }),
    );
    expect(summary).toContain("1 error · 1 warn · 0 info · 1 skipped · 1 CRASHED");
    expect(summary).not.toContain("{");
  });
});
