// stdio MCP surface of the brainbag graph engine — the spec's two traversal
// tools (graph_related, graph_get) over the same store API the CLI and the
// dashboard use. Tools are named graph_* so the brainbag-mcp epic can mount
// or absorb them later. The Markdown store is never touched here: the server
// only opens the disposable SQLite index (creating an empty one when absent —
// unknown names then resolve to the structured empty result).
import { homedir } from 'node:os'
import { join } from 'node:path'

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

import type { EntityType, GraphEntity, GraphStore, Neighborhood } from './model.js'
import { ENTITY_TYPES } from './model.js'
import type { EntityDetail } from './store.js'
import { SqliteGraphStore } from './store.js'

/**
 * The MCP surface needs entity counts (graph_get) on top of the spec's
 * GraphStore contract; SqliteGraphStore provides them through detail().
 */
export interface GraphToolStore extends GraphStore {
  detail(name: string): Promise<EntityDetail | null>
}

export const GRAPH_DB_ENV = 'BRAINBAG_GRAPH_DB'

/** Spec default: the disposable index co-located with the store. */
export const DEFAULT_GRAPH_DB = join(homedir(), 'basic-memory', '.graph', 'index.sqlite')

/**
 * Spec db-path conventions: an explicit --db flag wins, then
 * BRAINBAG_GRAPH_DB, then the co-located index beside the store.
 */
export function resolveGraphDbPath(
  opts: { dbFlag?: string; env?: Record<string, string | undefined> } = {},
): string {
  return opts.dbFlag ?? opts.env?.[GRAPH_DB_ENV] ?? DEFAULT_GRAPH_DB
}

// Output shapes (raw zod shapes — registerTool's outputSchema form) mirroring
// schema/graph.schema.json. The SDK validates both directions: arguments
// against inputSchema, the returned structuredContent against outputSchema
// (non-conforming output is an error).
const entityTypeSchema = z.enum(ENTITY_TYPES)

const graphEntitySchema = z.object({
  id: z.string().min(1),
  type: entityTypeSchema,
  name: z.string().min(1),
  aliases: z.array(z.string()),
  confidence: z.number().min(0).max(1),
  present: z.boolean(),
})

const storeInfoSchema = z.object({
  path: z.string(),
  builtAt: z.string().nullable(),
  noteCount: z.number().int().min(0),
  entityCount: z.number().int().min(0),
})

const relatedEntrySchema = z.object({
  via: z.string().min(1),
  entity: graphEntitySchema,
  confidence: z.number().min(0).max(1),
  provenance: z.array(z.string().min(1)),
})

/** graph_related output shape — the same object as `brainbag graph related-to --json`. */
const neighborhoodOutputShape = {
  entity: graphEntitySchema.nullable(),
  depth: z.number().int().min(1).max(4),
  related: z.array(relatedEntrySchema),
  store: storeInfoSchema,
}

/** graph_get output shape — the entity plus how much graph evidence points at it. */
const entityDetailOutputShape = {
  entity: graphEntitySchema.nullable(),
  mentionCount: z.number().int().min(0),
  relationCount: z.number().int().min(0),
}

/** graph_related — the traversal tool. Thin over store.related(). */
export async function graphRelated(
  store: GraphToolStore,
  args: { to: string; depth?: number; types?: readonly EntityType[]; limit?: number },
): Promise<Neighborhood> {
  return store.related(args.to, {
    depth: args.depth,
    types: args.types,
    limit: args.limit,
  })
}

/** graph_get result — the spec's "entity + mention/relation counts, or null when unknown". */
export interface EntityDetailResult {
  entity: GraphEntity | null
  mentionCount: number
  relationCount: number
}

/** graph_get — the lookup tool. Thin over store.detail(). */
export async function graphGet(
  store: GraphToolStore,
  args: { name: string },
): Promise<EntityDetailResult> {
  const detail = await store.detail(args.name)
  // Structured empty result — an unknown name is an answer, not a crash.
  return detail ?? { entity: null, mentionCount: 0, relationCount: 0 }
}

/** CallToolResult with both the JSON payload and its text form for legacy clients. */
function toolOutput(structured: object): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured as Record<string, unknown>,
  }
}

export const MCP_SERVER_NAME = 'brainbag-graph'
export const MCP_SERVER_VERSION = '0.1.0'

/** Build the stdio MCP server over a graph store. Connect a transport to serve. */
export function createGraphMcpServer(store: GraphToolStore): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    { capabilities: { tools: {} } },
  )

  server.registerTool(
    'graph_related',
    {
      title: 'Graph neighborhood',
      description:
        'Walk the neighborhood around an entity in the brainbag knowledge graph. ' +
        'Resolves `to` against permalinks, titles, and aliases, then walks relations ' +
        'breadth-first, returning each neighbor with the connecting edge predicate ' +
        'and note:line provenance. An unknown name returns a structured empty ' +
        'result (entity: null), not an error.',
      inputSchema: {
        to: z
          .string()
          .min(1)
          .describe('Permalink, title, or alias of the entity to walk from'),
        depth: z
          .number()
          .int()
          .min(1)
          .max(4)
          .default(1)
          .describe('BFS depth, 1..4 (default 1)'),
        types: z
          .array(entityTypeSchema)
          .optional()
          .describe('Only return neighbors of these entity types'),
        limit: z.number().int().min(0).optional().describe('Maximum number of related entries'),
      },
      outputSchema: neighborhoodOutputShape,
    },
    async (args) => toolOutput(await graphRelated(store, args)),
  )

  server.registerTool(
    'graph_get',
    {
      title: 'Graph entity lookup',
      description:
        'Look up one entity in the brainbag knowledge graph by permalink, title, or ' +
        'alias. Returns the entity with its mention and relation counts; the entity ' +
        'is null with zero counts when the name is unknown.',
      inputSchema: {
        name: z.string().min(1).describe('Permalink, title, or alias of the entity'),
      },
      outputSchema: entityDetailOutputShape,
    },
    async (args) => toolOutput(await graphGet(store, args)),
  )

  return server
}

export interface GraphMcpServerHandle {
  /** Resolves once the stdio connection closes (client disconnect). */
  waitClosed(): Promise<void>
  /** Close the connection and the store. Idempotent. */
  close(): Promise<void>
}

/** Open the index, wire the two tools, and serve over stdio until disconnect. */
export async function startGraphMcpServer(options: {
  dbPath: string
  /** DI seam for tests; defaults to the real stdio transport. */
  transport?: Transport
}): Promise<GraphMcpServerHandle> {
  const store = new SqliteGraphStore({ dbPath: options.dbPath })
  const server = createGraphMcpServer(store)
  const closed = new Promise<void>((resolve) => {
    // McpServer wraps the low-level Server; Protocol carries the close hook.
    server.server.onclose = () => resolve()
  })
  try {
    await server.connect(options.transport ?? new StdioServerTransport())
  } catch (cause) {
    store.close()
    throw cause
  }
  let closeCalled = false
  return {
    waitClosed: () => closed,
    close: async () => {
      if (closeCalled) return
      closeCalled = true
      await server.close()
      store.close()
    },
  }
}
