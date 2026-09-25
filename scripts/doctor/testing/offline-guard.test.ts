// @vitest-environment node
//
// Offline guard (spec D4): no doctor test may reach the real toolchain, the
// real PATH, or the network. Every test builds its world through testing/ —
// fixture homes, fake executables, scripted answers — and this guard fails CI
// the moment a test file starts reaching past that seam.
//
// This file exempts itself (its own pattern literals would self-match) and
// environment/node.test.ts, whose job IS the real adapter — exercised only
// through its explicit fixture seams (pathEnv, home, pypiBase).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DOCTOR_DIR = join(import.meta.dirname, "..");

/** This file — exempt from its own scan (its pattern literals would self-match). */
const SELF = join("testing", "offline-guard.test.ts");
/** Adapter unit test — constructs the real adapter, always with fixture seams. */
const ADAPTER_TEST = join("environment", "node.test.ts");
/** Fake-server driver — the one test file allowed a child_process import, for the Node runtime only. */
const MCP_DRIVER = join("testing", "mcp-server.test.ts");

/**
 * Patterns that mean a test is reaching past the fixture seam. Each entry
 * pairs the regex with the failure it exists to prevent.
 */
const FORBIDDEN: { pattern: RegExp; reason: string; /** Skip this pattern for these files. */ except?: string[]; /** Apply this pattern ONLY to these files. */ only?: string[] }[] = [
  {
    // Constructing the real adapter directly defaults it to the real machine
    // (real PATH, real home). Tests must go through testing/testEnvironment,
    // which binds every seam explicitly. The adapter's own unit test is the
    // one place a direct construction is meaningful — always fixture-bound.
    pattern: /\bnew NodeEnvironment\b/,
    reason: "constructs the real NodeEnvironment directly — use testing/testEnvironment",
    except: [ADAPTER_TEST],
  },
  {
    // The real PATH leaks real uv/claude into test outcomes.
    pattern: /process\.env\.PATH/,
    reason: "consults the real PATH — bind the fixture fake-bin via withHome instead",
  },
  {
    // Absolute locations of real tools: a fixture must never point at them.
    pattern: /(\/usr(\/local)?\/bin|\/opt\/homebrew\/bin|\/bin)\/(uv|uvx|claude|basic-memory)\b/,
    reason: "references a real tool by absolute path",
  },
  {
    // Spawning a real tool by bare name instead of the fixture fake.
    pattern: /spawn\(\s*["'](uv|uvx|claude|basic-memory)["']/,
    reason: "spawns a real tool by name — spawn the fixture fake via the Environment port",
  },
  {
    // Tests never fetch: network answers are scripted (probeHttp/pypiLatest).
    pattern: /\bfetch\(/,
    reason: "calls fetch directly — script the answer via withHome's env stubs",
  },
  {
    // Real hosts, even mentioned in URLs, mean an accidental live probe.
    pattern: /\bpypi\.org\b|\bbasicmemory\.com\b/,
    reason: "references a real network host — loopbacks and scripted answers only",
  },
  {
    // The fake-server driver may spawn ONLY the Node runtime itself: any
    // other BARE spawn( target there could reach a real tool. (env.spawn(
    // through the Environment port is the intended seam, not a violation —
    // hence the lookbehind excluding receiver-qualified calls.)
    pattern: /(?<![\w.])spawn\((?!process\.execPath)/,
    reason: "the fake-server driver may spawn only process.execPath",
    only: [MCP_DRIVER],
  },
];

async function listTestFiles(dir: string, base: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = base === "" ? entry.name : join(base, entry.name);
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listTestFiles(full, rel)));
    else if (entry.isFile() && entry.name.endsWith(".test.ts")) files.push(rel);
  }
  return files.sort();
}

describe("offline guard — doctor tests never reach the real machine", () => {
  it("finds the guard's own tree (sanity: the scan covers scripts/doctor)", async () => {
    const files = await listTestFiles(DOCTOR_DIR, "");
    expect(files).toContain(SELF);
    expect(files).toContain(ADAPTER_TEST);
    expect(files).toContain(MCP_DRIVER);
  });

  it("holds for every doctor test file", async () => {
    const files = (await listTestFiles(DOCTOR_DIR, "")).filter((f) => f !== SELF);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const content = await readFile(join(DOCTOR_DIR, file), "utf8");
      for (const { pattern, reason, except, only } of FORBIDDEN) {
        if (!pattern.test(content)) continue;
        if (except?.includes(file)) continue;
        if (only !== undefined && !only.includes(file)) continue;
        violations.push(`${file}: ${reason} (matches ${pattern.source})`);
      }
    }
    expect(violations).toEqual([]);
  });
});
