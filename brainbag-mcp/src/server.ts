import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrainbagConfig } from "./config.js";
import { registerForgetTool } from "./tools/forget.js";
import { registerLinkTool } from "./tools/link.js";

/** Server identity reported during the MCP initialize handshake. */
export const SERVER_NAME = "brainbag-mcp";
export const SERVER_VERSION = "0.1.0";

/**
 * Assemble the brainbag-mcp server over the SDK's high-level McpServer: one
 * `registerTool` line per workflow tool (schema validation, listing, and
 * dispatch come from the SDK). The registry holds the tools landed so far,
 * not the full six yet — remember, recall, timeline, and brief arrive in
 * their own tasks.
 */
export function createServer(config: BrainbagConfig): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );
  registerForgetTool(server, config);
  registerLinkTool(server, config);
  return server;
}
