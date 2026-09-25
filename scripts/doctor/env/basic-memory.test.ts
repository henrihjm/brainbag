// @vitest-environment node
//
// env.basic-memory — reads the same `uv tool list` output install.sh greps,
// through the Environment port with a scripted fake uv (spec D4: no real
// uv anywhere in the suite).

import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { BASIC_MEMORY_INSTALL_COMMAND, basicMemoryCheck } from "./basic-memory.ts";
import { parseUvToolList } from "./uv-tool-list.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

const TOOL_LIST = "basic-memory v0.23.2\n- basic-memory\n- bm";

async function run(options: WithHomeOptions) {
  const fx = await withHome(options);
  try {
    return await basicMemoryCheck.run({ env: fx.env, options: OPTIONS });
  } finally {
    await fx.dispose();
  }
}

describe("env.basic-memory", () => {
  it("is healthy when `uv tool list` carries basic-memory", async () => {
    const result = await run({ tools: { uv: { stdout: TOOL_LIST } } });
    expect(result.findings).toEqual([]);
    expect(result.skipped).toBeUndefined();
  });

  it("errors when uv has no basic-memory tool, with the install FixPlan", async () => {
    const result = await run({ tools: { uv: { stdout: "other-tool v1.0.0" } } });
    const row = matrixRow("env.basic-memory");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.checkId).toBe(row.id);
    expect(finding.severity).toBe(row.severity);
    expect(finding.title).toBe(row.title);
    expect(finding.fix.kind).toBe(row.fixKind);
    expect(finding.fix.command).toEqual([...BASIC_MEMORY_INSTALL_COMMAND]);
  });

  it("skips when uv is missing — env.uv carries that finding", async () => {
    const result = await run({});
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("uv is not installed");
  });

  it("skips when `uv tool list` fails instead of reporting a false finding", async () => {
    const result = await run({ tools: { uv: { stdout: "boom", exitCode: 1 } } });
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("uv tool list");
  });
});

describe("parseUvToolList", () => {
  it("extracts tool names and versions, dropping executable lines", () => {
    expect(parseUvToolList(`${TOOL_LIST}\n`)).toEqual([{ name: "basic-memory", version: "0.23.2" }]);
  });

  it("strips the v prefix and tolerates a missing version", () => {
    expect(parseUvToolList("basic-memory v1.2.3\nbare-tool\n")).toEqual([
      { name: "basic-memory", version: "1.2.3" },
      { name: "bare-tool", version: null },
    ]);
  });

  it("returns [] for empty output", () => {
    expect(parseUvToolList("")).toEqual([]);
  });
});
