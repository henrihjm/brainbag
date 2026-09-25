// @vitest-environment node
//
// The --fix pass end to end (spec: read-only by default; mutation is a
// separate, announced, re-verified pass):
//   - a drifted Cursor config merges to canonical, the checks re-run clean,
//     exit 0, and --json stdout stays pure (D6) with announce lines on stderr;
//   - a manual-row finding renders as instructions only — nothing executes;
//   - a crashed check aborts BEFORE the fix pass — the doctor never mutates
//     on a degraded audit (exit 3, file untouched, no backup).
// main() is driven directly with a mocked registry against fixture homes,
// exactly like cli-exit-codes.test.ts (D4: no real tooling, no network).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configPath } from "./clients.ts";
import { canonicalMergePlan } from "./mcp/config-state.ts";
import { withHome } from "./testing/withHome.ts";
import type { Check, CheckResult, Environment } from "./types.ts";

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

afterEach(() => {
  registryState.checks.length = 0;
});

/** A scripted re-verification check: clean once the on-disk entry is canonical, drifting before that. */
function driftedCursorCheck(env: Environment, file: string): Check {
  return {
    id: "mcp.cursor.command-canonical",
    category: "mcp",
    run: async (): Promise<CheckResult> => {
      const onDisk = await env.readFile(file);
      const entry = onDisk === null ? null : readBasicMemoryEntry(onDisk);
      if (isCanonical(entry)) return { findings: [] };
      return {
        findings: [
          {
            checkId: "mcp.cursor.command-canonical",
            severity: "warn",
            title: "Cursor's basic-memory command drifted from canonical",
            explanation: "The entry lacks --prerelease=allow; dependency resolution will fail on the next spawn.",
            evidence: { path: file },
            fix: {
              kind: "auto",
              description: "Rewrite entry to canonical command",
              fileEdit: { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
            },
          },
        ],
      };
    },
  };
}

function readBasicMemoryEntry(content: string): unknown {
  const parsed = JSON.parse(content) as { mcpServers?: Record<string, unknown> };
  return parsed.mcpServers?.["basic-memory"] ?? null;
}

function isCanonical(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  const record = entry as { command?: unknown; args?: unknown };
  return (
    record.command === "uvx" &&
    Array.isArray(record.args) &&
    record.args.join(" ") === "--prerelease=allow basic-memory mcp"
  );
}

async function backupFiles(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((name) => name.includes(".bak-"));
}

describe("main — the --fix pass", () => {
  it("merges a drifted config to canonical, re-verifies clean, exits 0, keeps --json stdout pure", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const before = await readFile(file, "utf8");
      registryState.checks.push(driftedCursorCheck(fx.env, file));

      const { captured, restore } = captureStreams();
      let code: number;
      try {
        code = await main(["--fix", "--home", fx.home, "--no-network", "--json"]);
      } finally {
        restore();
      }

      expect(code).toBe(0);
      // stdout is exactly one JSON object; announce lines stayed on stderr.
      const report = JSON.parse(captured.stdout) as {
        summary: { error: number; warn: number };
        fixesApplied: Array<{ checkId: string; action: string }>;
        fixesRemaining: unknown[];
      };
      expect(report.fixesApplied).toHaveLength(1);
      expect(report.fixesApplied[0].checkId).toBe("mcp.cursor.command-canonical");
      expect(report.fixesApplied[0].action).toContain("backup:");
      expect(report.fixesRemaining).toEqual([]);
      expect(report.summary.warn).toBe(0);
      expect(report.summary.error).toBe(0);
      expect(captured.stderr).toContain("fix mcp.cursor.command-canonical: Rewrite entry to canonical command");
      // The re-verification really re-ran: the on-disk entry is canonical and
      // the backup holds the original bytes.
      expect(isCanonical(readBasicMemoryEntry(await readFile(file, "utf8")))).toBe(true);
      expect(isCanonical(readBasicMemoryEntry(before))).toBe(false);
      const backups = await backupFiles(join(fx.home, ".cursor"));
      expect(backups).toHaveLength(1);
      expect(await readFile(join(fx.home, ".cursor", backups[0]), "utf8")).toBe(before);
    } finally {
      await fx.dispose();
    }
  });

  it("announces on stdout in human mode, then shows the post-fix report", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      registryState.checks.push(driftedCursorCheck(fx.env, file));

      const { captured, restore } = captureStreams();
      let code: number;
      try {
        code = await main(["--fix", "--home", fx.home, "--no-network"]);
      } finally {
        restore();
      }

      expect(code).toBe(0);
      // Human mode: the announce and the fix-pass section share stdout, in order.
      const announceAt = captured.stdout.indexOf("fix mcp.cursor.command-canonical:");
      const sectionAt = captured.stdout.indexOf("fix pass —");
      expect(announceAt).toBeGreaterThanOrEqual(0);
      expect(sectionAt).toBeGreaterThan(announceAt);
      expect(captured.stdout).toContain("1 repair(s) applied, 0 not applied");
    } finally {
      await fx.dispose();
    }
  });

  it("renders a manual-row finding as instructions only — nothing executes", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const before = await readFile(file, "utf8");
      registryState.checks.push({
        id: "mcp.cursor.handshake",
        category: "mcp",
        run: async (): Promise<CheckResult> => ({
          findings: [
            {
              checkId: "mcp.cursor.handshake",
              severity: "warn",
              title: "Handshake failed",
              explanation: "The configured command could not be started.",
              evidence: { path: file },
              fix: { kind: "manual", description: "re-run after env fixes" },
            },
          ],
        }),
      });

      const { captured, restore } = captureStreams();
      let code: number;
      try {
        code = await main(["--fix", "--home", fx.home, "--no-network", "--json"]);
      } finally {
        restore();
      }

      // The warn finding remains — a manual fix cannot clear it, so exit 2.
      expect(code).toBe(2);
      const report = JSON.parse(captured.stdout) as {
        fixesApplied: unknown[];
        fixesRemaining: unknown[];
        findings: Array<{ checkId: string; fix: { kind: string; description: string } }>;
      };
      expect(report.fixesApplied).toEqual([]);
      expect(report.fixesRemaining).toEqual([]);
      // The instruction is still visible in the findings list.
      expect(report.findings.some((f) => f.checkId === "mcp.cursor.handshake" && f.fix.description.length > 0)).toBe(
        true,
      );
      // And the config file was never touched.
      expect(await readFile(file, "utf8")).toBe(before);
    } finally {
      await fx.dispose();
    }
  });

  it("never mutates when a check crashed — exit 3 before the fix pass, no backup", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const before = await readFile(file, "utf8");
      registryState.checks.push(driftedCursorCheck(fx.env, file));
      registryState.checks.push({
        id: "sys.crasher",
        category: "sys",
        run: async (): Promise<CheckResult> => {
          throw new Error("check exploded");
        },
      });

      const { captured, restore } = captureStreams();
      let code: number;
      try {
        code = await main(["--fix", "--home", fx.home, "--no-network", "--json"]);
      } finally {
        restore();
      }

      expect(code).toBe(3);
      // The error object is the stdout payload; the config is untouched and no
      // backup exists — a degraded audit never reaches mutation.
      const error = JSON.parse(captured.stdout) as { error: unknown };
      expect(error).toHaveProperty("error");
      expect(await readFile(file, "utf8")).toBe(before);
      expect(await backupFiles(join(fx.home, ".cursor"))).toEqual([]);
    } finally {
      await fx.dispose();
    }
  });
});
