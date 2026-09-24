/**
 * Core types for the memory store layer — the one seam every screen uses.
 * Pure TypeScript, no React imports: this module is shared by the server-side
 * store implementation, API route handlers, and later the UI screens.
 */

export interface Observation {
  category: string;
  content: string;
  tags: string[];
}

export interface Relation {
  predicate: string;
  /** Wikilink inner text exactly as written, e.g. "Security Requirements" or "Henri|the owner". */
  target: string;
  /** Store-relative path of the note the link resolves to; null when the link dangles. */
  resolvedTo: string | null;
  /** Set on backlink entries: the note that contains the relation. */
  sourcePath?: string;
}

/**
 * A frontmatter key the dashboard does not model. Preserved byte-for-byte on
 * every write so anything another client writes survives a dashboard save.
 */
export interface UnknownFrontmatterKey {
  key: string;
  /** Raw source lines for this key, verbatim. */
  raw: string;
}

export interface Entity {
  /** Store-relative path, e.g. "projects/pt-dashboard.md". */
  path: string;
  title: string;
  /** Frontmatter `type`, defaulting to "note". */
  type: string;
  tags: string[];
  permalink: string | null;
  /** Store-relative folder, "" for the store root. */
  folder: string;
  /** fs mtime — the store's only clock. */
  updatedAt: string;
  observations: Observation[];
  relations: Relation[];
  /**
   * Relations in other notes that resolve to this one. Always computed by
   * `read`; empty in `list` results that skip hydration.
   */
  backlinks: Relation[];
  /** Prose body: markdown outside the frontmatter and Observations/Relations sections. */
  content: string;
  /** Exact file bytes, for the source editor. */
  raw: string;
  /** Set when the file could not be parsed; observations/relations are then empty. */
  parseError?: string;
  /**
   * External-change stamp for optimistic concurrency. Set by `read`; pass it
   * back as `ifUnchangedSince` on update — a mismatch fails with CONFLICT
   * (409) instead of silently overwriting another client's write.
   */
  fingerprint?: Fingerprint;
}

export interface EntityInput {
  title: string;
  type: string;
  tags: string[];
  /** null/undefined: derive a kebab-case permalink from the title. */
  permalink?: string | null;
  /**
   * Unknown frontmatter keys to write. Omitted/undefined: carry the file's
   * existing unknown keys over untouched (they must survive every save).
   * An explicit array replaces them — the UI only does this deliberately.
   */
  unknownFrontmatter?: UnknownFrontmatterKey[];
  /** Prose body: the markdown outside the Observations/Relations sections. */
  content: string;
  observations: Observation[];
  relations: Array<Omit<Relation, "resolvedTo" | "sourcePath">>;
}

/** External-change stamp captured at read; checked before every write. */
export interface Fingerprint {
  mtimeMs: number;
  size: number;
}

export interface ListOptions {
  folder?: string;
  type?: string;
  tag?: string;
  sortBy?: "title" | "type" | "updatedAt";
  sortDir?: "asc" | "desc";
}

export interface SearchOptions {
  tag?: string;
  type?: string;
  folder?: string;
  limit?: number;
}

export interface SearchResult {
  path: string;
  title: string;
  type: string;
  folder: string;
  updatedAt: string;
  /** Single-line excerpt around the first match. */
  snippet: string;
  /** Match span inside `snippet`, for highlighting. */
  matchStart: number;
  matchEnd: number;
  matchedIn: "title" | "content" | "tag";
}

export interface GraphNode {
  path: string;
  title: string;
  type: string;
}

export interface GraphEdge {
  /** Path of the note holding the relation. */
  source: string;
  predicate: string;
  /** Resolved target path; null for dangling links (rendered distinctly). */
  target: string | null;
  /** Wikilink inner text as written, for dangling-edge display. */
  targetLabel: string;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface SyncStatus {
  /** Whether a basic-memory CLI could be probed at all. */
  available: boolean;
  /** Best-effort raw status output; null when unavailable. */
  detail: string | null;
}

export interface ParseErrorEntry {
  path: string;
  error: string;
}

export interface DanglingRelationEntry {
  path: string;
  predicate: string;
  target: string;
}

export interface PermalinkCollisionEntry {
  permalink: string;
  paths: string[];
}

export interface HealthReport {
  storeExists: boolean;
  entityCount: number;
  parseErrors: ParseErrorEntry[];
  danglingRelations: DanglingRelationEntry[];
  permalinkCollisions: PermalinkCollisionEntry[];
  /** Best-effort probe of `basic-memory status`; never throws. */
  sync: SyncStatus;
}

export type SortBy = NonNullable<ListOptions["sortBy"]>;
export type SortDir = NonNullable<ListOptions["sortDir"]>;
