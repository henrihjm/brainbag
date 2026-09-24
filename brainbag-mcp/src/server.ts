import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toolDefinitions, type ToolContext } from "./tools/registry.js";

/** Server identity reported during the MCP initialize handshake. */
export const SERVER_NAME = "brainbag-mcp";
export const SERVER_VERSION = "0.1.0";

function jsonResult(result: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
  };
}

/**
 * Tool failures are isError results, not protocol errors — the calling model
 * reads the message (e.g. the available template set) and corrects its next
 * call, instead of the client surfacing a transport-level failure.
 */
function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

/**
 * Assemble the brainbag-mcp server from the tool registry (McpServer, since
 * the first tool landed): every definition registers with its zod input
 * schema and annotation hints, and results come back as pretty-printed JSON
 * text content.
 */
export function createServer(context: ToolContext): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );
  for (const tool of toolDefinitions) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args) => {
        try {
          return jsonResult(await tool.run(args, context));
        } catch (error) {
          return errorResult(error);
        }
      },
    );
  }
  return server;
}
