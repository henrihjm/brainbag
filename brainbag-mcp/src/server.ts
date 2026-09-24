import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { RecallSource } from "./tools/recall.js";
import { registerRecall } from "./tools/recall.js";

/** Server identity reported during the MCP initialize handshake. */
export const SERVER_NAME = "brainbag-mcp";
export const SERVER_VERSION = "0.1.0";

/**
 * Assemble the brainbag-mcp server and its tool registry.
 *
 * The first tool (recall) migrated the scaffold from the low-level Server to
 * McpServer.registerTool; the remaining workflow tools (remember, forget,
 * link, timeline, brief) register here the same way as they land. The index
 * is injected — the server stays a pure protocol shell, which keeps the
 * handshake testable against any RecallSource.
 */
export function createServer(index: RecallSource): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );
  registerRecall(server, index);
  return server;
}
