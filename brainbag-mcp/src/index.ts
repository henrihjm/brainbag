// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

/**
 * Entry point: resolve config (fail fast on a missing store, naming the fix),
 * then serve MCP over stdio. Nothing but protocol frames ever reaches stdout.
 */
async function main(): Promise<void> {
  // Validation is the job here; the resolved paths are consumed by the tools
  // as they land in follow-up tasks.
  loadConfig(process.env);

  const server = createServer();
  await server.connect(new StdioServerTransport());
  // The stdio transport keeps the process alive while the client is connected.
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.name === "ConfigError") {
    console.error(error.message);
  } else {
    console.error(
      `brainbag-mcp: unexpected startup error: ${
        error instanceof Error ? (error.stack ?? error.message) : String(error)
      }`,
    );
  }
  process.exit(1);
});
