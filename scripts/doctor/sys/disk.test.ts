// @vitest-environment node
//
// sys.disk — threshold measurement over the scripted diskFree answer; the
// fixture default (unknown) skips with a reason.

import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { DISK_FREE_THRESHOLD_BYTES, diskCheck } from "./disk.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

async function run(options: WithHomeOptions) {
  const fx = await withHome(options);
  try {
    return await diskCheck.run({ env: fx.env, options: OPTIONS });
  } finally {
    await fx.dispose();
  }
}

describe("sys.disk", () => {
  it("is healthy at the threshold and above", async () => {
    const at = await run({ env: { diskFree: DISK_FREE_THRESHOLD_BYTES } });
    expect(at.findings).toEqual([]);
    const above = await run({ env: { diskFree: 2 * DISK_FREE_THRESHOLD_BYTES } });
    expect(above.findings).toEqual([]);
  });

  it("warns below 1 GiB and reports the measurement, with no repair", async () => {
    const result = await run({ env: { diskFree: 512 * 1024 * 1024 } });
    const row = matrixRow("sys.disk");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.checkId).toBe(row.id);
    expect(finding.severity).toBe(row.severity);
    expect(finding.title).toBe(row.title);
    expect(finding.evidence.freeBytes).toBe(512 * 1024 * 1024);
    expect(finding.evidence.freeGiB).toBe(0.5);
    expect(finding.fix.kind).toBe("none");
  });

  it("skips when free space cannot be determined", async () => {
    const result = await run({}); // fixture default: diskFree null
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("could not determine");
  });
});
