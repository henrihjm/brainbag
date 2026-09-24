// @vitest-environment node
//
// mcp.<client>.command-canonical per-row behavior from the matrix (warn ·
// auto): healthy canonical entries in both config formats yield no finding;
// every drift yields one warn finding with full evidence and an auto merge
// fix; states other checks own (no entry, unparseable, absent client) skip
// with the owner named. All against fixture homes — no real machine (D4).

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CANONICAL_COMMAND, configPath, type ClientName } from "../clients.ts";
import { CANONICAL_SERVER_COMMAND } from "../matrix.ts";
import type { CheckContext, DoctorOptions } from "../types.ts";
import { withHome, type FixtureHome, type WithHomeOptions } from "../testing/withHome.ts";
import { describeDrift, runCommandCanonicalCheck } from "./command-canonical.ts";
import { matrixRow } from "./declarations.ts";

/** Build, run assertions, always dispose — fixtures never outlive their test. */
async function withFixture(
  options: WithHomeOptions,
  run: (fx: Awaited<ReturnType<typeof withHome>>) => Promise<void>,
): Promise<void> {
  const fx = await withHome(options);
  try {
    await run(fx);
  } finally {
    await fx.dispose();
  }
}

function ctxFor(fx: FixtureHome): CheckContext {
  const options: DoctorOptions = { fix: false, json: false, timeoutMs: 10_000, noNetwork: true };
  return { env: fx.env, options };
}

/** The platform a client's fixture needs (claude-desktop exists on darwin only). */
function platformFor(client: ClientName): WithHomeOptions["platform"] {
  return client === "claude-desktop" ? "darwin" : "linux";
}

async function runFor(client: ClientName, options: WithHomeOptions) {
  const fx = await withHome({ platform: platformFor(client), ...options });
  try {
    const result = await runCommandCanonicalCheck(client, ctxFor(fx));
    return { result, fx };
  } finally {
    await fx.dispose();
  }
}

const ALL_CLIENTS: readonly ClientName[] = [
  "claude-desktop",
  "claude-code",
  "cursor",
  "codex",
  "vscode",
];

describe("mcp.<client>.command-canonical — healthy", () => {
  it("canonical entry in every client's own config format yields no finding", async () => {
    for (const client of ALL_CLIENTS) {
      await withFixture(
        { platform: platformFor(client), clients: { [client]: "canonical" } },
        async (fx) => {
          const result = await runCommandCanonicalCheck(client, ctxFor(fx));
          expect(result.findings, `${client} should be healthy`).toEqual([]);
          expect(result.skipped, `${client} should not skip`).toBeUndefined();
        },
      );
    }
  });
});

describe("mcp.<client>.command-canonical — drift", () => {
  it("drifted entry (lost --prerelease=allow) warns with matrix severity, evidence, and auto merge fix", async () => {
    const row = matrixRow("mcp.cursor.command-canonical");
    for (const client of ALL_CLIENTS) {
      const { result, fx } = await runFor(client, { clients: { [client]: "drifted" } });
      expect(result.findings, `${client} should report drift`).toHaveLength(1);
      const finding = result.findings[0];
      expect(finding.checkId).toBe(`mcp.${client}.command-canonical`);
      expect(finding.severity).toBe(row.severity); // warn, from the matrix
      expect(finding.evidence.configuredCommand).toBe("uvx basic-memory mcp");
      expect(finding.evidence.canonicalCommand).toBe(CANONICAL_SERVER_COMMAND);
      expect(String(finding.evidence.drift)).toContain("--prerelease=allow");
      expect(finding.evidence.path).toBe(join(fx.home, configPath(client, platformFor(client)) ?? ""));
      expect(finding.fix.kind).toBe(row.fixKind); // auto, from the matrix
      expect(finding.fix.fileEdit?.kind).toBe("merge");
      expect(finding.fix.fileEdit?.path).toBe(finding.evidence.path);
      expect(finding.fix.restartHint).toBeTruthy();
    }
  });

  it("a stale absolute path to a specific uvx install is drift", async () => {
    await withFixture({ clients: { cursor: "canonical" } }, async (fx) => {
      // An absolute path that still resolves to a uvx — the fixture's fake
      // bin, never a real tool location (offline guard forbids those).
      const staleUvx = join(fx.fakeBin, "uvx");
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      await fx.env.writeFile(
        file,
        JSON.stringify({
          mcpServers: {
            "basic-memory": {
              command: staleUvx,
              args: CANONICAL_COMMAND.slice(1),
            },
          },
        }),
      );
      const result = await runCommandCanonicalCheck("cursor", ctxFor(fx));
      expect(result.findings).toHaveLength(1);
      expect(String(result.findings[0].evidence.drift)).toContain("command is");
      expect(result.findings[0].evidence.configuredCommand).toContain("uvx");
    });
  });

  it("extra unexpected arguments are drift", async () => {
    await withFixture({ clients: { cursor: "canonical" } }, async (fx) => {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      await fx.env.writeFile(
        file,
        JSON.stringify({
          mcpServers: {
            "basic-memory": {
              command: "uvx",
              args: ["--prerelease=allow", "basic-memory", "mcp", "--verbose"],
            },
          },
        }),
      );
      const result = await runCommandCanonicalCheck("cursor", ctxFor(fx));
      expect(result.findings).toHaveLength(1);
      expect(String(result.findings[0].evidence.drift)).toContain("--verbose");
    });
  });

  it("reordered canonical arguments are drift", async () => {
    await withFixture({ clients: { cursor: "canonical" } }, async (fx) => {
      const file = join(fx.home, configPath("cursor", "linux") ?? "");
      await fx.env.writeFile(
        file,
        JSON.stringify({
          mcpServers: {
            "basic-memory": {
              command: "uvx",
              args: ["basic-memory", "mcp", "--prerelease=allow"],
            },
          },
        }),
      );
      const result = await runCommandCanonicalCheck("cursor", ctxFor(fx));
      expect(result.findings).toHaveLength(1);
      expect(String(result.findings[0].evidence.drift)).toContain("order");
    });
  });
});

describe("mcp.<client>.command-canonical — skip discipline", () => {
  it("skips when no basic-memory entry exists, naming server-registered as the owner", async () => {
    for (const client of ALL_CLIENTS) {
      const { result } = await runFor(client, { clients: { [client]: "no-server" } });
      expect(result.findings, `${client} should not double-report`).toEqual([]);
      expect(result.skipped?.reason, `${client} skip names the owner`).toContain("server-registered");
    }
  });

  it("skips when the config is missing or unparseable (config-parse owns it)", async () => {
    for (const variant of ["no-config", "unparseable"] as const) {
      const { result } = await runFor("cursor", { clients: { cursor: variant } });
      expect(result.findings).toEqual([]);
      expect(result.skipped?.reason).toContain("config-parse");
    }
  });

  it("skips when the client is not installed", async () => {
    const { result } = await runFor("cursor", {});
    expect(result.findings).toEqual([]);
    expect(result.skipped?.reason).toContain("not installed");
  });

  it("skips claude-desktop on Linux with the platform reason (D7)", async () => {
    const fx = await withHome({ platform: "linux", clients: { "claude-desktop": "canonical" } });
    try {
      const result = await runCommandCanonicalCheck("claude-desktop", ctxFor(fx));
      expect(result.findings).toEqual([]);
      expect(result.skipped?.reason).toContain("macOS-only");
    } finally {
      await fx.dispose();
    }
  });
});

describe("describeDrift — unit", () => {
  it("names the missing flag, extra argument, wrong command, and reorder", () => {
    expect(describeDrift(["uvx", "basic-memory", "mcp"])).toContain('"--prerelease=allow"');
    expect(describeDrift(["uvx", "--prerelease=allow", "basic-memory", "mcp", "--verbose"])).toContain("--verbose");
    expect(describeDrift(["npx", "basic-memory", "mcp"])).toContain("npx");
    // Same set of args, different order: nothing missing, nothing extra — order.
    expect(describeDrift(["uvx", "basic-memory", "mcp", "--prerelease=allow"])).toContain("order");
  });
});
