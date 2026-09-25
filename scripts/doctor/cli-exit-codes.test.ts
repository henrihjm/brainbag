// CLI-shell tests: exit codes 0/1/2/3, stdout-pure-JSON discipline, help and
// startup errors. main() is driven directly with a mocked registry so every
// exit path is exercised offline (spec D4/D6); one test spawns the real bin
// shim to prove the tsx registration chain works end to end.

import { execFile } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { withHome } from "./testing/withHome.ts";
import type { Check, Finding } from "./types.ts";

const execFileAsync = promisify(execFile);

const registryState = vi.hoisted(() => ({ checks: [] as unknown[] }));

vi.mock("./registry.ts", () => ({
  registerCheck: () => undefined,
  getChecks: () => registryState.checks,
  clearChecks: () => {
    registryState.checks.length = 0;
  },
}));

// Import AFTER the mock is registered (vitest hoists vi.mock above imports).
const { main } = await import("./cli.ts");

interface Captured {
  stdout: string;
  stderr: string;
}

function captureStreams(): { captured: Captured; restore: () => void } {
  const captured: Captured = { stdout: "", stderr: "" };
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = ((chunk: string) => {
    captured.stdout += chunk;
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string) => {
    captured.stderr += chunk;
    return true;
  }) as typeof process.stderr.write;
  return {
    captured,
    restore: () => {
      process.stdout.write = origOut;
      process.stderr.write = origErr;
    },
  };
}

function finding(checkId: string, severity: Finding["severity"]): Finding {
  return {
    checkId,
    severity,
    title: `${checkId} title`,
    explanation: "explained",
    evidence: { path: "/tmp/x" },
    fix: { kind: "none", description: "no repair" },
  };
}

function check(id: string, severity: Finding["severity"], opts: { crash?: boolean } = {}): Check {
  return {
    id,
    category: "sys",
    run: async () => {
      if (opts.crash) throw new Error("check exploded");
      return { findings: [finding(id, severity)] };
    },
  };
}

afterEach(() => {
  registryState.checks.length = 0;
});

describe("main — exit codes", () => {
  it("0 with zero registered checks (scaffold state)", async () => {
    const { captured, restore } = captureStreams();
    try {
      const code = await main([]);
      expect(code).toBe(0);
      expect(captured.stdout).toContain("no findings");
    } finally {
      restore();
    }
  });

  it("2 when only warn findings exist", async () => {
    registryState.checks.push(check("sys.warnish", "warn"));
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--json"]);
      expect(code).toBe(2);
      const report = JSON.parse(captured.stdout) as { summary: { warn: number } };
      expect(report.summary.warn).toBe(1);
    } finally {
      restore();
    }
  });

  it("2 when only info findings exist", async () => {
    registryState.checks.push(check("sys.infoish", "info"));
    const { captured, restore } = captureStreams();
    try {
      const code = await main([]);
      expect(code).toBe(2);
      expect(captured.stdout).toContain("INFO sys.infoish");
    } finally {
      restore();
    }
  });

  it("1 when an error finding exists", async () => {
    registryState.checks.push(check("sys.broken", "error"));
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--json"]);
      expect(code).toBe(1);
      const report = JSON.parse(captured.stdout) as { summary: { error: number } };
      expect(report.summary.error).toBe(1);
    } finally {
      restore();
    }
  });
});

describe("main — stdout purity under --json", () => {
  it("stdout is exactly one JSON object; human summary stays on stderr", async () => {
    registryState.checks.push(check("sys.warnish", "warn"));
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--json"]);
      expect(code).toBe(2);
      const report = JSON.parse(captured.stdout) as {
        generatedAt: string;
        platform: { os: string; home: string };
        summary: { error: number; warn: number; info: number; skipped: number };
        findings: unknown[];
        fixesApplied: unknown[];
      };
      expect(report.generatedAt).toBeTruthy();
      expect(report.platform.os).toBe("linux");
      expect(report.findings).toHaveLength(1);
      expect(report.fixesApplied).toEqual([]);
      expect(captured.stderr).toContain("doctor:");
      expect(captured.stderr).not.toContain("{");
    } finally {
      restore();
    }
  });
});

describe("main — doctor failures (exit 3)", () => {
  it("reports a crashed check with a JSON error object and exit 3", async () => {
    registryState.checks.push(check("sys.crashy", "warn", { crash: true }));
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--json"]);
      expect(code).toBe(3);
      const payload = JSON.parse(captured.stdout) as {
        error: { message: string; crashedChecks: Array<{ checkId: string; message: string }> };
      };
      expect(payload.error.crashedChecks).toEqual([
        { checkId: "sys.crashy", message: "check exploded" },
      ]);
    } finally {
      restore();
    }
  });

  it("reports a crashed check in human mode without emitting JSON", async () => {
    registryState.checks.push(check("sys.crashy", "warn", { crash: true }));
    const { captured, restore } = captureStreams();
    try {
      const code = await main([]);
      expect(code).toBe(3);
      expect(captured.stdout).toContain("doctor failure");
      expect(captured.stderr).toContain("crashed");
      expect(captured.stdout).not.toContain('"error"');
    } finally {
      restore();
    }
  });

  it("exit 3 on an unknown flag, with a JSON error object under --json", async () => {
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--json", "--bogus"]);
      expect(code).toBe(3);
      const payload = JSON.parse(captured.stdout) as { error: { message: string } };
      expect(payload.error.message).toMatch(/unknown flag/);
    } finally {
      restore();
    }
  });

  it("exit 3 on an unknown --check id", async () => {
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--check=nope"]);
      expect(code).toBe(3);
      expect(captured.stdout).toBe("");
      expect(captured.stderr).toMatch(/unknown check id/);
    } finally {
      restore();
    }
  });
});

describe("main — help", () => {
  it("prints usage to stdout and exits 0", async () => {
    const { captured, restore } = captureStreams();
    try {
      const code = await main(["--help"]);
      expect(code).toBe(0);
      expect(captured.stdout).toContain("Usage: doctor");
      expect(captured.stderr).toBe("");
    } finally {
      restore();
    }
  });
});

describe("bin shim — real process spawn", () => {
  it("boots the tsx registration chain under plain node: --json stdout is one JSON object, exit never 3", async () => {
    // The spawned CLI runs the real registry against the real machine, so the
    // exact findings depend on the host (clients installed or not — spec: CI
    // needs nothing real). What must hold everywhere: the chain boots, stdout
    // is exactly one JSON object (purity), no check crashed (exit 3 would mean
    // the doctor itself failed). --no-network keeps the spawn offline-honest
    // (spec D4): no real endpoint probe.
    const binDir = dirname(fileURLToPath(import.meta.url));
    let result: { code: number | undefined; stdout: string };
    try {
      // execFileAsync resolves only on exit code 0 — the code rides on the error object otherwise.
      const { stdout } = await execFileAsync(process.execPath, ["bin.mjs", "--json", "--no-network"], { cwd: binDir });
      result = { code: 0, stdout };
    } catch (err) {
      // Non-zero exits (0 healthy / 1 errors / 2 warn-info) reject the
      // promise — the code rides on the error object.
      const failure = err as { code: number | undefined; stdout: string };
      result = { code: failure.code, stdout: failure.stdout };
    }
    expect([0, 1, 2]).toContain(result.code);
    expect(() => JSON.parse(result.stdout)).not.toThrow();
    const report = JSON.parse(result.stdout) as {
      generatedAt: string;
      summary: { error: number; warn: number; info: number; skipped: number };
      findings: unknown[];
    };
    expect(report.generatedAt).toBeTruthy();
    expect(typeof report.summary.error).toBe("number");
    expect(Array.isArray(report.findings)).toBe(true);
  }, 30_000);

  it("runs under plain node and exits 0 on a healthy fixture home", async () => {
    // The spawned process loads the REAL registry, so it must audit a
    // machine we control (D4): a fixture home with a healthy store, scoped
    // to this wave's category so sibling waves' checks (e.g. ChatGPT's
    // absent-config info finding) cannot leak into the exit code.
    const fixture = await withHome({
      store: [
        { path: "alpha.md", content: "---\ntitle: Alpha\npermalink: alpha\n---\n\nSee [[Beta]].\n" },
        { path: "beta.md", content: "---\ntitle: Beta\npermalink: beta\n---\n\nBack to [[alpha]].\n" },
      ],
    });
    try {
      const binDir = dirname(fileURLToPath(import.meta.url));
      const result = await execFileAsync(
        process.execPath,
        ["bin.mjs", "--category=store", `--home=${fixture.home}`],
        {
          cwd: binDir,
        },
      );
      expect(result.stdout).toContain("no findings");
      expect(result.stderr).toBe("");
    } finally {
      await fixture.dispose();
    }
  }, 30_000);

  it("spawns to exit 1 when the fixture home has no store — a real error finding", async () => {
    const fixture = await withHome({}); // no store directory
    try {
      const binDir = dirname(fileURLToPath(import.meta.url));
      await expect(
        execFileAsync(process.execPath, ["bin.mjs", `--home=${fixture.home}`], { cwd: binDir }),
      ).rejects.toMatchObject({ code: 1 });
    } finally {
      await fixture.dispose();
    }
  }, 30_000);
});
