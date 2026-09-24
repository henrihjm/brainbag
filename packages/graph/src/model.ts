// Data model of the brainbag knowledge graph — the shared contract every
// surface (CLI, MCP tools, dashboard export) builds on. Every note in the
// Markdown store is a node of type `note` (identity = permalink); the five
// subject types are extracted from note content by the extractors (a later
// PR). The same shape is published as a JSON Schema file at
// schema/graph.schema.json for non-TypeScript consumers.

export type EntityType =
  | 'person'
  | 'project'
  | 'tool'
  | 'decision'
  | 'date'
  | 'note'

export const ENTITY_TYPES: readonly EntityType[] = [
  'person',
  'project',
  'tool',
  'decision',
  'date',
  'note',
]

export type MentionSignal =
  | 'wikilink'
  | 'observation'
  | 'relation'
  | 'frontmatter'
  | 'date-pattern'

export const MENTION_SIGNALS: readonly MentionSignal[] = [
  'wikilink',
  'observation',
  'relation',
  'frontmatter',
  'date-pattern',
]

export interface GraphEntity {
  /** Permalink; slugified for bare names. Stable identity across rebuilds. */
  id: string
  type: EntityType
  name: string
  aliases: string[]
  /** 0..1 — how strongly the source conventions back this entity. */
  confidence: number
  /** false = phantom note (unresolved wikilink target, no file on disk). */
  present: boolean
}

export interface GraphMention {
  /** Id of the entity mentioned. */
  entity: string
  /** Note permalink — provenance. */
  note: string
  /** 1-based line in the note file. */
  line: number
  signal: MentionSignal
  confidence: number
}

export interface GraphRelation {
  subject: string
  predicate: string
  object: string
  note: string
  /** 1-based line; the DDL permits NULL but every v1 writer supplies one. */
  line: number
  confidence: number
}

export interface StoreInfo {
  path: string
  /** ISO timestamp of the last full rebuild; null before the first build. */
  builtAt: string | null
  noteCount: number
  entityCount: number
}

export interface RelatedEntry {
  /** Predicate of the relation edge, or "mentions" for a mention edge. */
  via: string
  entity: GraphEntity
  confidence: number
  /** "note.md:line" provenance of the edges that reached this entity. */
  provenance: string[]
}

export interface Neighborhood {
  /** Null when the name resolved to nothing — the structured empty result. */
  entity: GraphEntity | null
  depth: number
  related: RelatedEntry[]
  store: StoreInfo
}

export interface BuildReport {
  storeDir: string
  dbPath: string
  builtAt: string
  notes: number
  entities: number
  mentions: number
  relations: number
}

/** Reserved for future build options; v1 builds are parameter-free. */
export type BuildOptions = Record<never, never>

export interface RelatedOptions {
  /** BFS depth, clamped to 1..4 (default 1). */
  depth?: number
  /** When set, only neighbors of these types are returned. */
  types?: readonly EntityType[]
  /** Maximum number of related entries, after the deterministic sort. */
  limit?: number
}

export interface GraphStore {
  /** Full deterministic rebuild of the index from the Markdown store. */
  build(storeDir: string, opts?: BuildOptions): Promise<BuildReport>
  /** Breadth-first walk of the neighborhood around an entity. */
  related(to: string, opts?: RelatedOptions): Promise<Neighborhood>
  /** Resolve a name against permalinks, titles, and aliases. */
  get(name: string): Promise<GraphEntity | null>
  /** The whole graph as {nodes, edges} — the dashboard contract. */
  export(): Promise<{ nodes: GraphEntity[]; edges: GraphRelation[] }>
}
