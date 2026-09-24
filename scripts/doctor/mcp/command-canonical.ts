// mcp.<client>.command-canonical (matrix: warn · auto) — is the registered
// basic-memory entry the exact canonical command?
//
// install.sh's rule is verbatim: `uvx --prerelease=allow basic-memory mcp`
// everywhere ("--prerelease=allow on EVERY uv/uvx command"). A drifted entry
// (lost --prerelease=allow, edited args, stale absolute path) resolves
// dependencies differently or not at all — warn, because the entry still
// points at basic-memory; the fix rewrites it to canonical as a merge, so the
// entry's other keys (if any) survive (spec D2).
//
// Skip discipline: no servers section / no entry → server-registered owns
// that finding; a structurally broken entry (command not a string) → the
// handshake check reports it; this check only judges a spawnable entry.

import { CLIENT_DISPLAY_NAMES, RESTART_HINTS, CANONICAL_COMMAND, type ClientName } from "../clients.ts";
import { CANONICAL_SERVER_COMMAND } from "../matrix.ts";
import type { CheckContext, CheckResult, EvidenceValue } from "../types.ts";
import {
  baseEvidence,
  canonicalMergePlan,
  entryCommand,
  findServerEntry,
  resolveForDownstreamChecks,
  serversObjectFor,
} from "./config-state.ts";
import { matrixRow, skipped } from "./declarations.ts";

/** Human one-liner for how a spawnable entry differs from the canonical argv. */
export function describeDrift(configured: readonly string[]): string {
  const canonical = CANONICAL_COMMAND as readonly string[];
  if (configured[0] !== canonical[0]) {
    return `command is "${configured[0]}", canonical is "${canonical[0]}"`;
  }
  const args = configured.slice(1);
  const missing = canonical.slice(1).filter((arg) => !args.includes(arg));
  if (missing.length > 0) return `missing ${missing.map((arg) => `"${arg}"`).join(", ")}`;
  const extra = args.filter((arg) => !canonical.slice(1).includes(arg));
  if (extra.length > 0) return `extra ${extra.map((arg) => `"${arg}"`).join(", ")}`;
  return "arguments are in a different order than the canonical command";
}

export async function runCommandCanonicalCheck(client: ClientName, ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow(`mcp.${client}.command-canonical`);
  const resolved = await resolveForDownstreamChecks(client, ctx.env);
  if (resolved.kind === "skip") return skipped(resolved.reason);

  const servers = serversObjectFor(resolved.config, client);
  const found = servers === null ? null : findServerEntry(servers, client);
  if (found === null) {
    return skipped(`no basic-memory entry is registered — reported by mcp.${client}.server-registered`);
  }

  const configured = entryCommand(found.entry);
  if (configured === null) {
    return skipped(
      `the registered entry is not a spawnable {command, args} structure — reported by mcp.${client}.handshake`,
    );
  }

  const canonical = CANONICAL_COMMAND as readonly string[];
  const isCanonical =
    configured.length === canonical.length && configured.every((part, index) => part === canonical[index]);
  if (isCanonical) return { findings: [] };

  const evidence: Record<string, EvidenceValue> = baseEvidence(client, resolved.path);
  evidence.configuredCommand = configured.join(" ");
  evidence.canonicalCommand = CANONICAL_SERVER_COMMAND;
  evidence.drift = describeDrift(configured);
  return {
    findings: [
      {
        checkId: row.id,
        severity: row.severity,
        title: row.title,
        explanation:
          `${CLIENT_DISPLAY_NAMES[client]} registers basic-memory with a command that is not the canonical ` +
          `"${CANONICAL_SERVER_COMMAND}" (${describeDrift(configured)}), so dependency resolution can fail ` +
          "when the client spawns it — the canonical form is required verbatim everywhere.",
        evidence,
        fix: {
          kind: row.fixKind,
          description:
            `rewrite the basic-memory entry in ${resolved.path} to the canonical command ` +
            "(merged into the existing config with a timestamped backup, neighbors untouched)",
          fileEdit: { path: resolved.path, kind: "merge", entry: canonicalMergePlan(client) },
          restartHint: RESTART_HINTS[client],
        },
      },
    ],
  };
}
