// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

/** Server identity reported during the MCP initialize handshake. */
export const SERVER_NAME = "brainbag-mcp";
export const SERVER_VERSION = "0.1.0";

/**
 * Assemble the brainbag-mcp server.
 *
 * The tool registry is intentionally empty in the scaffold — the six workflow
 * tools (remember, recall, forget, link, timeline, brief) land in follow-up
 * tasks. The low-level Server is deliberate: the high-level McpServer only
 * installs its tools/list handler with the first registered tool, so an empty
 * McpServer answers tools/list with -32601 instead of an empty registry. This
 * must answer { tools: [] }. Migrating to McpServer.registerTool belongs to
 * the first tool PR.
 */
export function createServer(): Server {
  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [] }));
  return server;
}
