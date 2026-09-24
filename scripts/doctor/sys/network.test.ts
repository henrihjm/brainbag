// @vitest-environment node
//
// sys.network — fail-soft (D5): unreachable and offline both warn, never
// error; --no-network skips up front; a reachable probe is healthy. The
// fixture scripts the probe answer — no test ever touches a real host.

import { describe, expect, it } from "vitest";
import { matrixRow } from "../matrix.ts";
import { withHome, type WithHomeOptions } from "../testing/withHome.ts";
import type { DoctorOptions } from "../types.ts";
import { NETWORK_PROBE_BUDGET_MS, NETWORK_PROBE_URL, networkCheck } from "./network.ts";

const OPTIONS: DoctorOptions = { fix: false, json: false, timeoutMs: 1_000, noNetwork: false };

async function run(options: WithHomeOptions, overrides: Partial<DoctorOptions> = {}) {
  const fx = await withHome(options);
  try {
    return await networkCheck.run({ env: fx.env, options: { ...OPTIONS, ...overrides } });
  } finally {
    await fx.dispose();
  }
}

describe("sys.network", () => {
  it("is healthy when the probe answers", async () => {
    const result = await run({ env: { probeHttp: "ok" } });
    expect(result.findings).toEqual([]);
    expect(result.skipped).toBeUndefined();
  });

  it("warns (never errors) when the probe is unreachable", async () => {
    const result = await run({}); // fixture default probeHttp: "unreachable"
    const row = matrixRow("sys.network");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0];
    expect(finding.checkId).toBe(row.id);
    expect(finding.severity).toBe(row.severity);
    expect(finding.severity).toBe("warn");
    expect(finding.evidence.result).toBe("unreachable");
    expect(finding.fix.kind).toBe("none");
  });

  it("warns fail-soft on a hard offline result too", async () => {
    const result = await run({ env: { probeHttp: "offline" } });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0].severity).toBe("warn");
  });

  it("skips up front under --no-network", async () => {
    const result = await run({}, { noNetwork: true });
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("--no-network");
  });

  it("probes PyPI within the documented budget", () => {
    expect(NETWORK_PROBE_BUDGET_MS).toBe(5_000);
    expect(NETWORK_PROBE_URL).toMatch(/^https:\/\//);
  });
});
