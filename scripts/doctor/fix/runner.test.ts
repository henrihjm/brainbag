// @vitest-environment node
//
// Fix runner core (spec D2): only matrix-auto fixes execute; manual/none
// findings render as instructions and never reach an applier; each action is
// announced before it runs; a refused fix degrades to "remaining" without
// aborting the pass. All against fixture homes (D4).

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { configPath } from "../clients.ts";
import { canonicalMergePlan } from "../mcp/config-state.ts";
import { loadAuditMatrix } from "../matrix.ts";
import { withHome } from "../testing/withHome.ts";
import type { DoctorOptions, Finding } from "../types.ts";
import { candidatesFor, manualFixIds, runFixPass } from "./runner.ts";

const ROWS = loadAuditMatrix().checks;
const OPTIONS: DoctorOptions = { fix: true, json: false, timeoutMs: 10_000, noNetwork: true };

function finding(checkId: string, fix: Finding["fix"]): Finding {
  return { checkId, severity: "warn", title: "t", explanation: "e", evidence: {}, fix };
}

async function writeOkTool(fx: Awaited<ReturnType<typeof withHome>>): Promise<void> {
  // The fixture only creates the fake bin when it places tools itself.
  const { mkdir } = await import("node:fs/promises");
  await mkdir(fx.fakeBin, { recursive: true });
  await writeFile(join(fx.fakeBin, "fixok"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
}

describe("candidatesFor — the matrix is the authority", () => {
  it("selects findings whose row and fix both say auto", () => {
    const candidates = candidatesFor(
      [finding("mcp.cursor.command-canonical", { kind: "auto", description: "d" })],
      ROWS,
    );
    expect(candidates).toHaveLength(1);
    expect(candidates[0].checkId).toBe("mcp.cursor.command-canonical");
  });

  it("never selects a finding whose MATRIX row says manual, even when the fix claims auto", () => {
    // Handshake's row is manual — a mischievous or buggy check must not
    // smuggle an executable fix past the runner.
    const candidates = candidatesFor(
      [finding("mcp.cursor.handshake", { kind: "auto", description: "should never run" })],
      ROWS,
    );
    expect(candidates).toEqual([]);
  });

  it("never selects a manual fix on an auto row", () => {
    const candidates = candidatesFor(
      [finding("mcp.cursor.command-canonical", { kind: "manual", description: "instructions only" })],
      ROWS,
    );
    expect(candidates).toEqual([]);
  });

  it("ignores findings for check ids outside the matrix", () => {
    const candidates = candidatesFor([finding("totally.unknown.check", { kind: "auto", description: "d" })], ROWS);
    expect(candidates).toEqual([]);
  });
});

describe("manualFixIds", () => {
  it("lists manual-repair findings so the report can name the instructions", () => {
    const ids = manualFixIds(
      [
        finding("mcp.cursor.handshake", { kind: "manual", description: "do this by hand" }),
        finding("mcp.cursor.command-canonical", { kind: "auto", description: "d" }),
      ],
      ROWS,
    );
    expect(ids).toEqual(["mcp.cursor.handshake"]);
  });
});

describe("runFixPass", () => {
  it("applies a fileEdit fix: merge lands, action carries the backup path", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const lines: string[] = [];
      const result = await runFixPass(
        [finding("mcp.cursor.command-canonical", {
          kind: "auto",
          description: "rewrite the entry to canonical",
          fileEdit: { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        })],
        ROWS,
        OPTIONS,
        fx.env,
        (line) => lines.push(line),
        "20260925T100000000Z",
      );
      expect(result.applied).toHaveLength(1);
      expect(result.applied[0].checkId).toBe("mcp.cursor.command-canonical");
      expect(result.applied[0].action).toContain("backup:");
      expect(result.remaining).toEqual([]);
      // The config really changed to canonical.
      const after = JSON.parse(await readFile(file, "utf8")) as { mcpServers: Record<string, unknown> };
      expect(after.mcpServers["basic-memory"]).toEqual({ command: "uvx", args: ["--prerelease=allow", "basic-memory", "mcp"] });
    } finally {
      await fx.dispose();
    }
  });

  it("applies a command fix through the Environment port", async () => {
    const fx = await withHome({});
    try {
      await writeOkTool(fx);
      const result = await runFixPass(
        [finding("env.uv", { kind: "auto", description: "run the installer stand-in", command: ["fixok"] })],
        ROWS,
        OPTIONS,
        fx.env,
        () => {},
        "20260925T100000000Z",
      );
      expect(result.applied).toHaveLength(1);
      expect(result.applied[0].action).toContain("fixok");
      expect(result.remaining).toEqual([]);
    } finally {
      await fx.dispose();
    }
  });

  it("announces each action BEFORE it runs, then its outcome", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const lines: string[] = [];
      await runFixPass(
        [finding("mcp.cursor.command-canonical", {
          kind: "auto",
          description: "rewrite the entry to canonical",
          fileEdit: { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
        })],
        ROWS,
        OPTIONS,
        fx.env,
        (line) => lines.push(line),
        "20260925T100000000Z",
      );
      expect(lines[0]).toBe("fix mcp.cursor.command-canonical: rewrite the entry to canonical");
      expect(lines[1]).toContain("applied");
      expect(lines).toHaveLength(2);
    } finally {
      await fx.dispose();
    }
  });

  it("routes a failed fix to remaining without aborting later candidates", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      // First candidate: merge into a file that will not parse (junk path).
      // Second candidate: a healthy command fix. The pass must survive the first.
      await writeOkTool(fx);
      const result = await runFixPass(
        [
          finding("mcp.cursor.command-canonical", {
            kind: "auto",
            description: "merge into junk",
            fileEdit: { path: join(fx.home, "junk", "config.json"), kind: "merge", entry: canonicalMergePlan("cursor") },
          }),
          finding("env.uv", { kind: "auto", description: "run the installer stand-in", command: ["fixok"] }),
        ],
        ROWS,
        OPTIONS,
        fx.env,
        () => {},
        "20260925T100000000Z",
      );
      expect(result.applied.map((a) => a.checkId)).toEqual(["env.uv"]);
      expect(result.remaining.map((r) => r.checkId)).toEqual(["mcp.cursor.command-canonical"]);
    } finally {
      await fx.dispose();
    }
  });

  it("reports needs-human when an auto fix names no executable action", async () => {
    const fx = await withHome({});
    try {
      const result = await runFixPass(
        [finding("env.uv", { kind: "auto", description: "empty plan" })],
        ROWS,
        OPTIONS,
        fx.env,
        () => {},
        "20260925T100000000Z",
      );
      expect(result.applied).toEqual([]);
      expect(result.remaining).toEqual([{ checkId: "env.uv", detail: "the auto fix names no executable action" }]);
    } finally {
      await fx.dispose();
    }
  });

  it("applies nothing for manual or none fixes — instructions only", async () => {
    const fx = await withHome({});
    try {
      const result = await runFixPass(
        [
          finding("mcp.cursor.handshake", { kind: "manual", description: "fix by hand" }),
          finding("sys.disk", { kind: "none", description: "no repair" }),
        ],
        ROWS,
        OPTIONS,
        fx.env,
        () => {},
        "20260925T100000000Z",
      );
      expect(result.applied).toEqual([]);
      expect(result.remaining).toEqual([]);
    } finally {
      await fx.dispose();
    }
  });

  it("is idempotent at the pass level: a second identical merge is already-satisfied, backup holds the original bytes", async () => {
    const fx = await withHome({ clients: { cursor: "drifted" } });
    try {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      const original = await readFile(file, "utf8");
      // Two fileEdit findings for the same file (a pathological but legal
      // case): the first merge fixes it, the second is already-satisfied and
      // writes nothing. One ledger spans the pass either way.
      const result = await runFixPass(
        [
          finding("mcp.cursor.command-canonical", {
            kind: "auto",
            description: "first merge",
            fileEdit: { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
          }),
          finding("mcp.cursor.server-registered", {
            kind: "auto",
            description: "second merge",
            fileEdit: { path: file, kind: "merge", entry: canonicalMergePlan("cursor") },
          }),
        ],
        ROWS,
        OPTIONS,
        fx.env,
        () => {},
        "20260925T100000000Z",
      );
      expect(result.applied).toHaveLength(1);
      expect(result.remaining).toEqual([]);
      expect(await readFile(`${file}.bak-20260925T100000000Z`, "utf8")).toBe(original);
    } finally {
      await fx.dispose();
    }
  });
});
