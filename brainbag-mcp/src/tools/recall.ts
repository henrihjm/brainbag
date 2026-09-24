import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RecallHit } from "../recallIndex.js";

/**
 * The recall tool: ranked hits, each citing its source file.
 *
 * v1 ranks lexically — tf-idf over tokens, exact title-phrase boost, recency
 * tiebreak — over the in-memory index built from the store scan and refreshed
 * by the watcher (spec: recall contract). Every hit carries the absolute path
 * and a heading-or-line locator so the client can read the source next.
 */

/** Input contract for recall (zod raw shape — the SDK turns it into JSON Schema). */
export const RecallInputSchema = {
  query: z
    .string()
    .min(1)
    .describe(
      "What to recall; ranked lexically with an exact title-phrase boost",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(20)
    .default(5)
    .describe("Maximum number of hits to return"),
  with_context: z
    .boolean()
    .default(false)
    .describe(
      "Include a one-line snippet from the best matching line of each hit",
    ),
};

/** Everything the recall payload builder needs from an index. */
export interface RecallSource {
  /** Number of indexed notes — 0 means an empty store. */
  readonly size: number;
  /** Store path, for guidance messages. */
  readonly storePath: string;
  search(query: string, limit: number, withContext?: boolean): RecallHit[];
}

/** The recall tool's structured result, returned as JSON text content. */
export type RecallPayload =
  | { query: string; storeEmpty: true; hits: []; guidance: string }
  | { query: string; storeEmpty: false; hits: RecallHit[] };

export function emptyStoreGuidance(storePath: string): string {
  return (
    `The store at ${storePath} has no notes yet, so there is nothing to recall. ` +
    `Capture your first note with the remember tool (e.g. remember with the ` +
    `content to keep), then call recall again — it finds notes once they exist.`
  );
}

/**
 * Shape the recall result. An empty store yields explicit capture guidance —
 * never an empty result that reads as "no matches"; a non-empty store with
 * zero hits is a legitimate empty hits list.
 */
export function recallResult(
  index: RecallSource,
  args: { query: string; limit: number; with_context: boolean },
): RecallPayload {
  if (index.size === 0) {
    return {
      query: args.query,
      storeEmpty: true,
      hits: [],
      guidance: emptyStoreGuidance(index.storePath),
    };
  }
  return {
    query: args.query,
    storeEmpty: false,
    hits: index.search(args.query, args.limit, args.with_context),
  };
}

const RECALL_DESCRIPTION =
  "Search the brainbag store and return ranked notes, each citing its " +
  "absolute file path plus a heading-or-line locator so the source can be " +
  "read next. Lexical ranking (tf-idf, exact title-phrase boost, recency " +
  "tiebreak); deterministic for a given store state.";

/** Register the recall tool on the server. */
export function registerRecall(server: McpServer, index: RecallSource): void {
  server.registerTool(
    "recall",
    {
      title: "Recall notes",
      description: RECALL_DESCRIPTION,
      inputSchema: RecallInputSchema,
      annotations: { readOnlyHint: true },
    },
    async ({ query, limit, with_context }) => {
      const payload = recallResult(index, { query, limit, with_context });
      return {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      };
    },
  );
}
