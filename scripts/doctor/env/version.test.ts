// @vitest-environment node
//
// env.version — PyPI drift with the D5 degrade paths: offline, --no-network,
// and unparseable versions all skip with reasons; only a confirmed older
// install warns. The scripted fake uv supplies the installed version.

import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { BASIC_MEMORY_UPGRADE_COMMAND, compareVersions, versionCheck } from "./version.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

const INSTALLED = { uv: { stdout: "basic-memory v0.23.2\n- basic-memory, bm" } };

async function run(options: WithHomeOptions, overrides: Partial<DoctorOptions> = {}) {
  const fx = await withHome(options);
  try {
    return await versionCheck.run({ env: fx.env, options: { ...OPTIONS, ...overrides } });
  } finally {
    await fx.dispose();
  }
}

describe("env.version", () => {
  it("is healthy when the installed version matches the latest release", async () => {
    const result = await run({ tools: INSTALLED, env: { pypiLatest: "0.23.2" } });
    expect(result.findings).toEqual([]);
    expect(result.skipped).toBeUndefined();
  });

  it("is healthy when the installed version is ahead of the release", async () => {
    const result = await run({ tools: INSTALLED, env: { pypiLatest: "0.9.9" } });
    expect(result.findings).toEqual([]);
  });

  it("warns with the upgrade FixPlan when the install is behind", async () => {
    const result = await run({ tools: INSTALLED, env: { pypiLatest: "0.24.0" } });
    const row = matrixRow("env.version");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.checkId).toBe(row.id);
    expect(finding.severity).toBe(row.severity);
    expect(finding.title).toBe(row.title);
    expect(finding.evidence).toEqual({ installed: "0.23.2", latest: "0.24.0" });
    expect(finding.fix.kind).toBe(row.fixKind);
    expect(finding.fix.command).toEqual([...BASIC_MEMORY_UPGRADE_COMMAND]);
  });

  it("skips with a reason when PyPI is unreachable (offline path)", async () => {
    const result = await run({ tools: INSTALLED }); // fixture default: PyPI answer null
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("PyPI is unreachable");
  });

  it("skips up front under --no-network", async () => {
    const result = await run({ tools: INSTALLED, env: { pypiLatest: "0.24.0" } }, { noNetwork: true });
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("--no-network");
  });

  it("skips when basic-memory is not a uv tool — env.basic-memory owns that", async () => {
    const result = await run({ tools: { uv: { stdout: "other-tool v1.0.0" } }, env: { pypiLatest: "0.24.0" } });
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("not installed as a uv tool");
  });

  it("skips when uv is missing", async () => {
    const result = await run({});
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("uv is not installed");
  });

  it("skips when the installed version is unreadable", async () => {
    const result = await run({ tools: { uv: { stdout: "basic-memory" } }, env: { pypiLatest: "0.24.0" } });
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("could not read the installed");
  });
});

describe("compareVersions", () => {
  it("orders numerically, not lexically", () => {
    expect(compareVersions("0.23.2", "0.24.0")).toBeLessThan(0);
    expect(compareVersions("0.9.9", "0.10.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
    expect(compareVersions("1.0.0", "0.23.2")).toBeGreaterThan(0);
  });

  it("strips a leading v", () => {
    expect(compareVersions("v1.0.0", "1.0.0")).toBe(0);
  });

  it("ranks a release above a pre-release of the same core", () => {
    expect(compareVersions("1.0.0-rc1", "1.0.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0-rc1", "1.0.0-rc2")).toBeLessThan(0);
  });

  it("returns null for unparseable input — callers skip, never guess", () => {
    expect(compareVersions("banana", "1.0.0")).toBeNull();
    expect(compareVersions("1.0.0", "")).toBeNull();
  });
});
