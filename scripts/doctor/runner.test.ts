// Runner tests: filtering, crash isolation, finding order, exit codes — all
// against a fake Environment, no machine access (spec D4).

import { describe, expect, it } from "vitest";
import type {
  Check,
  CheckContext,
  CheckResult,
  DoctorOptions,
  Environment,
  Finding,
} from "./types.ts";
import { exitCodeFor, runDoctor } from "./runner.ts";

export function fakeEnv(): Environment {
  return {
    platform: "linux",
    home: "/tmp/fake-home",
    which: async () => null,
    spawn: async () => {
      throw new Error("fake env: spawn not wired in this test");
    },
    readFile: async () => null,
    writeFile: async () => undefined,
    listFiles: async () => [],
    stat: async () => ({ exists: false, readable: false, size: 0, mtimeMs: 0 }),
    diskFree: async () => null,
    probeHttp: async () => "unreachable",
    pypiLatest: async () => null,
    pathIncludesDir: async () => false,
  };
}

export function baseOptions(overrides: Partial<DoctorOptions> = {}): DoctorOptions {
  return {
    fix: false,
    json: false,
    timeoutMs: 1234,
    noNetwork: false,
    ...overrides,
  };
}

function finding(checkId: string, severity: Finding["severity"]): Finding {
  return {
    checkId,
    severity,
    title: `${checkId} title`,
    explanation: `${checkId} explanation`,
    evidence: { path: "/tmp/x" },
    fix: { kind: "none", description: "no repair" },
  };
}

function check(
  id: string,
  category: Check["category"],
  run: (ctx: CheckContext) => Promise<CheckResult>,
): Check {
  return { id, category, run };
}

function okFindings(...findings: Finding[]): Promise<CheckResult> {
  return Promise.resolve({ findings });
}

describe("runDoctor", () => {
  it("runs zero checks into an empty outcome", async () => {
    const outcome = await runDoctor([], baseOptions(), fakeEnv());
    expect(outcome).toEqual({ findings: [], skipped: [], crashed: [] });
    expect(exitCodeFor(outcome)).toBe(0);
  });

  it("sorts findings error → warn → info, then by checkId", async () => {
    const checks: Check[] = [
      check("c.info-late", "sys", () => okFindings(finding("c.info-late", "info"))),
      check("b.warn", "sys", () => okFindings(finding("b.warn", "warn"))),
      check("a.error", "sys", () => okFindings(finding("a.error", "error"))),
      check("d.info-early", "sys", () => okFindings(finding("d.info-early", "info"))),
    ];
    const outcome = await runDoctor(checks, baseOptions(), fakeEnv());
    expect(outcome.findings.map((f) => f.checkId)).toEqual([
      "a.error",
      "b.warn",
      "c.info-late",
      "d.info-early",
    ]);
  });

  it("isolates a crashing check and still runs the others", async () => {
    const ran: string[] = [];
    const checks: Check[] = [
      check("ok.one", "env", (ctx) => {
        ran.push(ctx.options.timeoutMs.toString());
        return okFindings(finding("ok.one", "warn"));
      }),
      check("boom.one", "env", () => Promise.reject(new Error("exploded"))),
      check("ok.two", "env", () => {
        ran.push("two");
        return Promise.resolve({ findings: [], skipped: { reason: "not installed" } });
      }),
    ];
    const outcome = await runDoctor(checks, baseOptions(), fakeEnv());
    expect(ran).toEqual(["1234", "two"]);
    expect(outcome.crashed).toEqual([{ checkId: "boom.one", message: "exploded" }]);
    expect(outcome.findings.map((f) => f.checkId)).toEqual(["ok.one"]);
    expect(outcome.skipped).toEqual([{ checkId: "ok.two", reason: "not installed" }]);
  });

  it("stringifies non-Error crashes", async () => {
    const checks: Check[] = [
      check("boom.raw", "env", () => Promise.reject("just a string")),
    ];
    const outcome = await runDoctor(checks, baseOptions(), fakeEnv());
    expect(outcome.crashed).toEqual([{ checkId: "boom.raw", message: "just a string" }]);
  });

  it("filters by --category", async () => {
    const ran: string[] = [];
    const checks: Check[] = [
      check("mcp.one", "mcp", () => {
        ran.push("mcp.one");
        return okFindings();
      }),
      check("store.one", "store", () => {
        ran.push("store.one");
        return okFindings();
      }),
      check("sys.one", "sys", () => {
        ran.push("sys.one");
        return okFindings();
      }),
    ];
    await runDoctor(checks, baseOptions({ categories: ["mcp", "sys"] }), fakeEnv());
    expect(ran).toEqual(["mcp.one", "sys.one"]);
  });

  it("filters by repeated --check ids", async () => {
    const ran: string[] = [];
    const checks: Check[] = [
      check("a.one", "env", () => {
        ran.push("a.one");
        return okFindings();
      }),
      check("a.two", "env", () => {
        ran.push("a.two");
        return okFindings();
      }),
    ];
    await runDoctor(checks, baseOptions({ checks: ["a.two"] }), fakeEnv());
    expect(ran).toEqual(["a.two"]);
  });

  it("hands each check the same environment port and resolved options", async () => {
    const env = fakeEnv();
    const seen: CheckContext[] = [];
    const checks: Check[] = [
      check("ctx.one", "env", (ctx) => {
        seen.push(ctx);
        return okFindings();
      }),
    ];
    const options = baseOptions({ noNetwork: true, home: "/tmp/h" });
    await runDoctor(checks, options, env);
    expect(seen).toHaveLength(1);
    expect(seen[0].env).toBe(env);
    expect(seen[0].options).toEqual(options);
  });
});

describe("exitCodeFor", () => {
  const outcome = (findings: Finding[], crashed: string[] = []) => ({
    findings,
    skipped: [],
    crashed: crashed.map((checkId) => ({ checkId, message: "boom" })),
  });

  it("0 when nothing was found", () => {
    expect(exitCodeFor(outcome([]))).toBe(0);
  });

  it("2 for warn-only or info-only findings", () => {
    expect(exitCodeFor(outcome([finding("x", "warn")]))).toBe(2);
    expect(exitCodeFor(outcome([finding("x", "info")]))).toBe(2);
    expect(exitCodeFor(outcome([finding("a", "warn"), finding("b", "info")]))).toBe(2);
  });

  it("1 when any error-severity finding exists", () => {
    expect(exitCodeFor(outcome([finding("x", "warn"), finding("y", "error")]))).toBe(1);
  });

  it("3 when any check crashed — a crash is a doctor failure, not a finding", () => {
    expect(exitCodeFor(outcome([finding("x", "error")], ["boom.one"]))).toBe(3);
    expect(exitCodeFor(outcome([], ["boom.one"]))).toBe(3);
  });
});
