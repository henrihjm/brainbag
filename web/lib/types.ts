// API contract types — mirrors the `brainbag serve` JSON API (spec:
// "System shape"). The Rust binary owns the server side; these types are the
// client's pinned reading of that contract.

/** Note list entry — index-backed, no body. */
export interface NoteSummary {
  path: string;
  title: string;
  permalink: string;
  tags: string[];
  /** Last modified, epoch ms. */
  mtime: number;
  wordCount: number;
  snippet: string;
}

/**
 * Full note as served by GET /api/notes/{path} and returned by successful
 * writes. `baseHash` is the on-disk content hash the client must echo back in
 * `If-Match` when saving.
 */
export interface NoteDetail {
  path: string;
  title: string;
  permalink: string;
  noteType: string | null;
  tags: string[];
  /** Parsed frontmatter (known fields plus unknown ones, verbatim). */
  frontmatter: Record<string, string | string[] | number | boolean | null>;
  body: string;
  /** Epoch ms. */
  mtime: number;
  /** Epoch ms from frontmatter `created`, else null. */
  created: number | null;
  /** Paths of notes linking here. */
  backlinks: string[];
  baseHash: string;
}

/** Body for POST /api/notes (capture). */
export interface CaptureInput {
  title: string;
  body: string;
  tags?: string[];
  /** Observation category, e.g. "decision". */
  category?: string;
}

/** Body for PUT /api/notes/{path}. */
export interface SaveInput {
  title?: string;
  body: string;
  tags?: string[];
}

export interface SearchResults {
  query: string;
  results: NoteSummary[];
}

export interface GraphNode {
  id: string;
  label: string;
  /** Store path of the note this node represents. */
  path: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: "wikilink" | "relation";
  label?: string | null;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Timeline entry — created falls back to mtime server-side when unknown. */
export interface TimelineNote {
  path: string;
  title: string;
  /** Epoch ms from frontmatter, else null. */
  created: number | null;
  /** Epoch ms. */
  mtime: number;
}

export type HealthCheck =
  | "orphan"
  | "broken_link"
  | "duplicate_permalink"
  | "missing_frontmatter"
  | "malformed_frontmatter"
  | "stale"
  | "secret_candidate";

export type Severity = "info" | "warning" | "high";

export interface HealthFinding {
  check: HealthCheck;
  severity: Severity;
  path: string;
  message: string;
  /** E.g. the unresolved wikilink target. */
  detail?: string | null;
}
