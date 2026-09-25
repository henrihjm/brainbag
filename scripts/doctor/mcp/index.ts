// The mcp family's declarations — one CheckDeclaration per matrix row this
// wave implements. checks.ts consumes these; a declaration whose id is
// outside the matrix fails registration (the registry validates), so this
// list can never drift from the fixture in the "extra check" direction, and
// the drift test covers the other.

import { CLIENT_NAMES, type ClientName } from "../clients.ts";
import type { CheckDeclaration } from "../registry.ts";
import type { CheckContext, CheckResult } from "../types.ts";
import { matrixRow } from "./declarations.ts";
import { runChatgptEndpointCheck } from "./chatgpt-endpoint.ts";
import { runCommandCanonicalCheck } from "./command-canonical.ts";
import { runConfigParseCheck } from "./config-parse.ts";
import { runHandshakeCheck } from "./handshake.ts";
import { runInstalledCheck } from "./installed.ts";
import { runServerRegisteredCheck } from "./server-registered.ts";

/** Declarations for the mcp family — every implemented matrix row in one place. */
export function mcpCheckDeclarations(): CheckDeclaration[] {
  const declarations: CheckDeclaration[] = [];
  for (const client of CLIENT_NAMES) {
    declarations.push(
      declare(client, "installed", (ctx) => runInstalledCheck(client, ctx)),
      declare(client, "config-parse", (ctx) => runConfigParseCheck(client, ctx)),
      declare(client, "server-registered", (ctx) => runServerRegisteredCheck(client, ctx)),
      declare(client, "command-canonical", (ctx) => runCommandCanonicalCheck(client, ctx)),
      declare(client, "handshake", (ctx) => runHandshakeCheck(client, ctx)),
    );
  }
  declarations.push(declareChatgpt());
  return declarations;
}

/** One per-client row declaration, with the matrix row's severity and fix kind. */
function declare(
  client: ClientName,
  check: "installed" | "config-parse" | "server-registered" | "command-canonical" | "handshake",
  run: (ctx: CheckContext) => Promise<CheckResult>,
): CheckDeclaration {
  const row = matrixRow(`mcp.${client}.${check}`);
  return { id: row.id, category: row.category, severity: row.severity, fixKind: row.fixKind, run };
}

function declareChatgpt(): CheckDeclaration {
  const row = matrixRow("mcp.chatgpt.endpoint");
  return {
    id: row.id,
    category: row.category,
    severity: row.severity,
    fixKind: row.fixKind,
    run: runChatgptEndpointCheck,
  };
}
