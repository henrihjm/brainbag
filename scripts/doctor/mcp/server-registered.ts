// mcp.<client>.server-registered (matrix: error · auto) — does the client's
// parsed config actually register a basic-memory server?
//
// The config parses (config-parse owns the alternative), but there is no
// basic-memory entry under the client's servers section — so this client's
// agent sessions have no route to the store. The auto fix inserts the
// canonical entry as a MERGE: the fix runner walks the servers path, adds one
// key, and writes back with a timestamped backup — every neighbor byte stays
// (spec D2). Nothing is reachable here that deletes or replaces.

import { CLIENT_DISPLAY_NAMES, RESTART_HINTS, type ClientName } from "../clients.ts";
import { CANONICAL_SERVER_COMMAND } from "../matrix.ts";
import type { CheckContext, CheckResult } from "../types.ts";
import {
  baseEvidence,
  canonicalMergePlan,
  findServerEntry,
  resolveForDownstreamChecks,
  serversObjectFor,
  serversPath,
} from "./config-state.ts";
import { matrixRow, skipped } from "./declarations.ts";

export async function runServerRegisteredCheck(client: ClientName, ctx: CheckContext): Promise<CheckResult> {
  const row = matrixRow(`mcp.${client}.server-registered`);
  const resolved = await resolveForDownstreamChecks(client, ctx.env);
  if (resolved.kind === "skip") return skipped(resolved.reason);

  const servers = serversObjectFor(resolved.config, client);
  const found = servers === null ? null : findServerEntry(servers, client);
  if (found !== null) return { findings: [] };

  const name = CLIENT_DISPLAY_NAMES[client];
  const section = serversPath(client).join(" → ");
  const evidence = baseEvidence(client, resolved.path);
  if (servers === null) {
    evidence.problem = `config has no ${section} section at all`;
  } else {
    evidence.registeredServers = Object.keys(servers).join(", ");
  }
  return {
    findings: [
      {
        checkId: row.id,
        severity: row.severity,
        title: row.title,
        explanation:
          `${name}'s config parses, but nothing in its ${section} section registers a basic-memory server, so ` +
          "this client's agent sessions have no route to the knowledge store.",
        evidence,
        fix: {
          kind: row.fixKind,
          description:
            `insert the canonical basic-memory entry (${CANONICAL_SERVER_COMMAND}) into ${resolved.path} — ` +
            "merged into the existing config, neighbors untouched",
          fileEdit: { path: resolved.path, kind: "merge", entry: canonicalMergePlan(client) },
          restartHint: RESTART_HINTS[client],
        },
      },
    ],
  };
}
