import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/**
 * Tool result shapes shared by all brainbag-mcp tools: structured data as
 * pretty-printed JSON text (readable in every client's transcript), and
 * failures as isError results carrying the caller-actionable message — never
 * a thrown stack trace and never a silent swallow.
 */

export function jsonResult(data: unknown): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

export function errorResult(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** The message of any thrown value — tool handlers see `unknown` errors. */
export function toolErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
