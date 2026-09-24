import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import type { BrainbagConfig } from "../config.js";
import { rememberTool } from "./remember.js";

/** Everything a tool needs to run: the resolved startup configuration. */
export interface ToolContext {
  readonly config: BrainbagConfig;
}

/**
 * One registered MCP tool. `inputSchema` is a zod raw shape; the SDK runs
 * every call through it before invoking `run`, so a tool always executes
 * against validated input.
 */
export interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: z.ZodRawShape;
  /** Behavior hints so client pre-approval behaves predictably. */
  readonly annotations: ToolAnnotations;
  /**
   * Run the tool with the validated input. The shared interface takes
   * `unknown` on both sides because the registry is heterogeneous: each tool
   * narrows the input with its own zod schema (defense in depth on top of
   * the SDK's check), and the server serializes whatever JSON-able result
   * comes back. Tools return plain result objects, never CallToolResults.
   */
  readonly run: (
    input: unknown,
    context: ToolContext,
  ) => Promise<unknown>;
}

/**
 * The tool registry — exactly the set `tools/list` reports. Each workflow
 * tool lands here with its zod schema and annotation hints.
 */
export const toolDefinitions: readonly ToolDefinition[] = [rememberTool];
