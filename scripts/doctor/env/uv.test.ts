// @vitest-environment node
//
// env.uv — healthy when uv is reachable (fixture fake on the fixture PATH),
// error when it is not, with the installer FixPlan only: this wave emits
// plans; the fix runner is a later wave.

import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { UV_INSTALL_COMMAND, envUvCheck } from "./uv.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

async function run(options: WithHomeOptions) {
  const fx = await withHome(options);
  try {
    return await envUvCheck.run({ env: fx.env, options: OPTIONS });
  } finally {
    await fx.dispose();
  }
}

describe("env.uv", () => {
  it("is healthy when uv is on the fixture PATH", async () => {
    const result = await run({ tools: { uv: "fake" } });
    expect(result.findings).toEqual([]);
    expect(result.skipped).toBeUndefined();
  });

  it("errors when uv is nowhere on the fixture PATH (local-bin fallback included)", async () => {
    const result = await run({});
    const row = matrixRow("env.uv");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.checkId).toBe(row.id);
    expect(finding.severity).toBe(row.severity);
    expect(finding.title).toBe(row.title);
    expect(finding.evidence.uv).toBeNull();
    expect(finding.fix.kind).toBe(row.fixKind);
    expect(finding.fix.command).toEqual([...UV_INSTALL_COMMAND]);
  });

  it("still errors when only uvx exists — uv is the gate install.sh checks", async () => {
    const result = await run({ tools: { uvx: "fake" } });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe("error");
  });

  it("explains why the finding matters", async () => {
    const result = await run({});
    expect(result.findings[0].explanation).toContain("launches the basic-memory server");
  });
});
