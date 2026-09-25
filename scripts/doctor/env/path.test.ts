// @vitest-environment node
//
// env.path — the include/miss pair the spec calls out: ~/.local/bin on the
// shell's PATH is healthy; uv living there while PATH misses it warns with a
// copyable snippet. The doctor never edits rc files (manual fix).

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { PATH_SNIPPET, pathCheck } from "./path.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

async function run(options: WithHomeOptions) {
  const fx = await withHome(options);
  try {
    return await pathCheck.run({ env: fx.env, options: OPTIONS });
  } finally {
    await fx.dispose();
  }
}

describe("env.path", () => {
  it("warns when uv lives in ~/.local/bin and PATH misses the directory", async () => {
    const fx = await withHome({ localBinTools: ["uv"] });
    try {
      const result = await pathCheck.run({ env: fx.env, options: OPTIONS });
      const row = matrixRow("env.path");
      expect(result.findings).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding.checkId).toBe(row.id);
      expect(finding.severity).toBe(row.severity);
      expect(finding.title).toBe(row.title);
      expect(finding.fix.kind).toBe(row.fixKind); // manual — never edit rc files
      expect(finding.fix.description).toContain(PATH_SNIPPET);
      expect(finding.evidence.localBin).toBe(join(fx.home, ".local/bin"));
    } finally {
      await fx.dispose();
    }
  });

  it("is healthy when ~/.local/bin is on the fixture PATH", async () => {
    const result = await run({ localBinTools: ["uv"], pathDirs: ["~/.local/bin"] });
    expect(result.findings).toEqual([]);
    expect(result.skipped).toBeUndefined();
  });

  it("is healthy when uv is reachable from PATH elsewhere", async () => {
    const result = await run({ tools: { uv: "fake" } });
    expect(result.findings).toEqual([]);
  });

  it("skips when uv is missing entirely — nothing for fresh shells to lose", async () => {
    const result = await run({});
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("uv is not installed");
  });
});
