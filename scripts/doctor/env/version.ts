// env.version — installed basic-memory vs the latest PyPI release
// (network-dependent). Offline or unparseable versions degrade to
// skipped-with-reason (spec D5); only a confirmed older install warns, with
// the upgrade FixPlan the repo's own convention implies: --prerelease=allow
// on EVERY uv command touching basic-memory.

import { matrixRow } from "../matrix.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";
import { readUvTools } from "./uv-tool-list.ts";

/** The upgrade command; the prerelease flag is never optional here. */
export const BASIC_MEMORY_UPGRADE_COMMAND = ["uv", "tool", "upgrade", "basic-memory", "--prerelease=allow"];

interface ParsedVersion {
  core: number[];
  /** Pre-release suffix after "-", or null for a release. */
  pre: string | null;
}

/**
 * Parse "0.23.2" / "v1.2.0-rc1". Core segments must be numeric and there
 * must be at least one; a pre-release suffix (after "-") is kept for
 * release-beats-prerelease ordering. null when the string is not a version
 * this comparator understands — callers skip rather than guess.
 */
export function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?$/.exec(raw.trim());
  if (match === null) return null;
  return { core: match[1].split(".").map(Number), pre: match[2] ?? null };
}

/**
 * Compare two version strings: <0 when a is older, 0 when equal, >0 when
 * newer; null when either side is unparseable. Cores compare numerically
 * (missing segments are zero); a release outranks a pre-release of the same
 * core; two pre-releases compare lexically — a drift warning only needs
 * "is installed behind latest", not full semver ordering.
 */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null || pb === null) return null;
  const length = Math.max(pa.core.length, pb.core.length);
  for (let i = 0; i < length; i += 1) {
    const ai = pa.core[i] ?? 0;
    const bi = pb.core[i] ?? 0;
    if (ai !== bi) return ai < bi ? -1 : 1;
  }
  if (pa.pre === null && pb.pre === null) return 0;
  if (pa.pre === null) return 1; // release > pre-release
  if (pb.pre === null) return -1;
  return pa.pre === pb.pre ? 0 : pa.pre < pb.pre ? -1 : 1;
}

export const versionCheck: CheckDeclaration = {
  id: "env.version",
  category: "env",
  severity: "warn",
  fixKind: "auto",
  run: async (ctx: CheckContext): Promise<CheckResult> => {
    if (ctx.options.noNetwork) {
      return {
        findings: [],
        skipped: { reason: "network disabled (--no-network) — version drift needs PyPI" },
      };
    }
    const tools = await readUvTools(ctx);
    if (!tools.ok) return { findings: [], skipped: { reason: tools.skipReason } };
    const installed = tools.entries.find((entry) => entry.name === "basic-memory") ?? null;
    if (installed === null) {
      return {
        findings: [],
        skipped: {
          reason: "basic-memory is not installed as a uv tool — the env.basic-memory check carries that finding",
        },
      };
    }
    if (installed.version === null) {
      return {
        findings: [],
        skipped: { reason: "could not read the installed basic-memory version from `uv tool list`" },
      };
    }
    const latest = await ctx.env.pypiLatest("basic-memory");
    if (latest === null) {
      return {
        findings: [],
        skipped: { reason: "PyPI is unreachable — cannot compare the installed version against the latest release" },
      };
    }
    const comparison = compareVersions(installed.version, latest);
    if (comparison === null) {
      return {
        findings: [],
        skipped: { reason: `could not compare versions (installed ${installed.version}, latest ${latest})` },
      };
    }
    if (comparison >= 0) return { findings: [] };
    const row = matrixRow("env.version");
    return {
      findings: [
        {
          checkId: row.id,
          severity: row.severity,
          title: row.title,
          explanation:
            "an outdated basic-memory can drift from what the client integrations expect; upgrading keeps the store format and MCP surface current.",
          evidence: { installed: installed.version, latest },
          fix: {
            kind: "auto",
            description: "upgrade basic-memory via uv (keeps --prerelease=allow)",
            command: [...BASIC_MEMORY_UPGRADE_COMMAND],
          },
        },
      ],
    };
  },
};
