import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, dirname, extname } from 'node:path'

import Database from 'better-sqlite3'

import { extractNote, type NoteExtract } from './extract.js'
import { parseFrontmatter } from './frontmatter.js'
import type {
  BuildOptions,
  BuildReport,
  EntityType,
  GraphEntity,
  GraphMention,
  GraphRelation,
  GraphStore,
  MentionSignal,
  Neighborhood,
  RelatedEntry,
  RelatedOptions,
  StoreInfo,
} from './model.js'
import { ENTITY_TYPES, MENTION_SIGNALS } from './model.js'
import { slugify, titleCase } from './slug.js'
import { walkMarkdownFiles, type StoreFile } from './walk.js'

// DDL — the spec's three tables and indexes verbatim, plus a `meta` key/value
// table for the rebuild metadata the surfaces report (builtAt, counts).
// relations.line is nullable per the spec's DDL, but every writer in this
// package supplies a 1-based line.
const DDL = `
CREATE TABLE IF NOT EXISTS entities (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('person','project','tool','decision','date','note')),
  name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  present INTEGER NOT NULL DEFAULT 1,
  confidence REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS mentions (
  entity_id TEXT NOT NULL REFERENCES entities(id),
  note_id TEXT NOT NULL,
  line INTEGER NOT NULL,
  signal TEXT NOT NULL,
  confidence REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS relations (
  subject TEXT NOT NULL REFERENCES entities(id),
  predicate TEXT NOT NULL,
  object TEXT NOT NULL REFERENCES entities(id),
  note_id TEXT NOT NULL,
  line INTEGER,
  confidence REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mentions_entity ON mentions(entity_id);
CREATE INDEX IF NOT EXISTS idx_relations_subject ON relations(subject);
CREATE INDEX IF NOT EXISTS idx_relations_object ON relations(object);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

const MIN_RELATED_DEPTH = 1
export const MAX_RELATED_DEPTH = 4
const DEFAULT_RELATED_DEPTH = 1

/** graph_get payload: the entity plus how much graph evidence points at it. */
export interface EntityDetail {
  entity: GraphEntity
  /** Rows in `mentions` pointing at this entity. */
  mentionCount: number
  /** Rows in `relations` with this entity as subject or object. */
  relationCount: number
}

export interface SqliteGraphStoreOptions {
  /** SQLite index file. `:memory:` keeps everything in RAM (tests). */
  dbPath: string
}

/** Entity write model for the extraction seam (see upsertEntity). */
export interface EntityInput {
  id: string
  type: EntityType
  name: string
  aliases?: readonly string[]
  present?: boolean
  confidence: number
}

interface EntityRow {
  id: string
  type: string
  name: string
  aliases: string
  present: number
  confidence: number
}

interface MentionRow {
  entity_id: string
  note_id: string
  line: number
  signal: string
  confidence: number
}

interface RelationRow {
  subject: string
  predicate: string
  object: string
  note_id: string
  line: number | null
  confidence: number
}

interface GraphEdge {
  via: string
  neighborId: string
  note: string
  line: number | null
  confidence: number
}

/** "note.md:12" — the provenance format shared by every surface. */
export function formatProvenance(note: string, line: number | null): string {
  return line === null ? `${note}.md` : `${note}.md:${line}`
}

export function isValidEntityType(type: string): type is EntityType {
  return (ENTITY_TYPES as readonly string[]).includes(type)
}

export function isValidMentionSignal(signal: string): signal is MentionSignal {
  return (MENTION_SIGNALS as readonly string[]).includes(signal)
}

function isConfidence(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1
}

/**
 * Merge an incoming entity into the stored one — the contract extractors
 * build on when several signals describe one id:
 * - a specific type upgrades `note` (and supplies the name); among
 *   specifics, first seen wins
 * - aliases union case-insensitively, existing order first
 * - present ORs; confidence takes the max
 */
export function mergeEntity(
  existing: GraphEntity,
  incoming: EntityInput,
): GraphEntity {
  const typeUpgrade = existing.type === 'note' && incoming.type !== 'note'
  return {
    id: existing.id,
    type: typeUpgrade ? incoming.type : existing.type,
    name: typeUpgrade ? incoming.name : existing.name,
    aliases: unionAliases(existing.aliases, incoming.aliases ?? []),
    present: existing.present || (incoming.present ?? true),
    confidence: Math.max(existing.confidence, incoming.confidence),
  }
}

export function unionAliases(
  existing: readonly string[],
  incoming: readonly string[],
): string[] {
  const merged: string[] = []
  const seen = new Set<string>()
  for (const alias of [...existing, ...incoming]) {
    const key = alias.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(alias)
  }
  return merged
}

export function clampDepth(depth: number): number {
  if (!Number.isFinite(depth)) return DEFAULT_RELATED_DEPTH
  return Math.min(MAX_RELATED_DEPTH, Math.max(MIN_RELATED_DEPTH, Math.floor(depth)))
}

function rowToEntity(row: EntityRow): GraphEntity {
  if (!isValidEntityType(row.type)) {
    throw new Error(`graph store: corrupt entity row — unknown type: ${row.type}`)
  }
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    aliases: parseAliases(row),
    confidence: row.confidence,
    present: row.present === 1,
  }
}

function parseAliases(row: EntityRow): string[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(row.aliases)
  } catch (cause) {
    throw new Error(`graph store: corrupt aliases JSON for entity ${row.id}`, { cause })
  }
  if (!Array.isArray(parsed) || parsed.some((alias) => typeof alias !== 'string')) {
    throw new Error(
      `graph store: corrupt aliases for entity ${row.id} — expected a JSON array of strings`,
    )
  }
  return parsed
}

function rowToRelation(row: RelationRow): GraphRelation {
  if (row.line === null) {
    throw new Error(
      `graph store: corrupt relation row — null line (${row.subject} -[${row.predicate}]-> ${row.object})`,
    )
  }
  return {
    subject: row.subject,
    predicate: row.predicate,
    object: row.object,
    note: row.note_id,
    line: row.line,
    confidence: row.confidence,
  }
}

function assertValidEntityInput(input: EntityInput): void {
  if (input.id.trim() === '') {
    throw new Error('graph store: entity id must be a non-empty string')
  }
  if (input.name.trim() === '') {
    throw new Error('graph store: entity name must be a non-empty string')
  }
  if (!isValidEntityType(input.type)) {
    throw new Error(`graph store: unknown entity type: ${input.type}`)
  }
  if (!isConfidence(input.confidence)) {
    throw new Error(`graph store: confidence must be within 0..1: ${input.confidence}`)
  }
}

function assertValidMention(mention: GraphMention): void {
  if (mention.entity.trim() === '' || mention.note.trim() === '') {
    throw new Error(
      'graph store: mention needs a non-empty entity id and note permalink',
    )
  }
  if (!Number.isInteger(mention.line) || mention.line < 1) {
    throw new Error(
      `graph store: mention line must be a 1-based integer: ${mention.line}`,
    )
  }
  if (!isValidMentionSignal(mention.signal)) {
    throw new Error(`graph store: unknown mention signal: ${mention.signal}`)
  }
  if (!isConfidence(mention.confidence)) {
    throw new Error(
      `graph store: confidence must be within 0..1: ${mention.confidence}`,
    )
  }
}

function assertValidRelation(relation: GraphRelation): void {
  if (
    relation.subject.trim() === '' ||
    relation.object.trim() === '' ||
    relation.predicate.trim() === '' ||
    relation.note.trim() === ''
  ) {
    throw new Error(
      'graph store: relation needs non-empty subject, predicate, object, and note',
    )
  }
  if (!Number.isInteger(relation.line) || relation.line < 1) {
    throw new Error(
      `graph store: relation line must be a 1-based integer: ${relation.line}`,
    )
  }
  if (!isConfidence(relation.confidence)) {
    throw new Error(
      `graph store: confidence must be within 0..1: ${relation.confidence}`,
    )
  }
}

/** Identity of one note file, resolved once and reused by both passes. */
interface NoteSource {
  permalink: string
  name: string
  markdown: string
}

/**
 * SQLite-backed GraphStore (better-sqlite3: synchronous, prebuilt binaries;
 * the driver stays swappable behind the GraphStore interface). The Markdown
 * store is read-only to this class: build() only walks and reads it, and the
 * only bytes ever written land in the db path.
 */
export class SqliteGraphStore implements GraphStore {
  private readonly db: Database.Database
  private readonly dbPath: string

  constructor(options: SqliteGraphStoreOptions) {
    this.dbPath = options.dbPath
    if (options.dbPath !== ':memory:') {
      mkdirSync(dirname(options.dbPath), { recursive: true })
    }
    this.db = new Database(options.dbPath)
    // Rollback journal, not WAL — WAL leaves -wal/-shm files beside the db,
    // and the index must stay confined to the single db path.
    this.db.pragma('journal_mode = DELETE')
    this.db.pragma('foreign_keys = ON')
    this.db.exec(DDL)
  }

  /** Release the SQLite handle (the CLI and tests shut down explicitly). */
  close(): void {
    this.db.close()
  }

  async build(storeDir: string, _opts: BuildOptions = {}): Promise<BuildReport> {
    if (!existsSync(storeDir)) {
      throw new Error(`graph store: store directory does not exist: ${storeDir}`)
    }
    const files = walkMarkdownFiles(storeDir)
    const builtAt = new Date().toISOString()
    const counts = this.rebuild(storeDir, files, builtAt)
    return { storeDir, dbPath: this.dbPath, builtAt, notes: files.length, ...counts }
  }

  async related(to: string, opts: RelatedOptions = {}): Promise<Neighborhood> {
    const depth = clampDepth(opts.depth ?? DEFAULT_RELATED_DEPTH)
    const store = this.storeInfo()
    const entity = this.resolveEntity(to)
    if (entity === null) {
      // Structured empty result — an unknown name is an answer, not a crash.
      return { entity: null, depth, related: [], store }
    }

    interface Hop {
      hop: number
      via: string
      confidence: number
      provenance: string[]
    }
    const discovered = new Map<string, Hop>()
    let frontier: string[] = [entity.id]
    for (let hop = 1; hop <= depth && frontier.length > 0; hop++) {
      const next: string[] = []
      for (const nodeId of frontier) {
        for (const edge of this.edgesFrom(nodeId)) {
          // Self-loops (a node and its own host note share an id) and edges
          // back to the start never contribute a neighborhood entry.
          if (edge.neighborId === nodeId || edge.neighborId === entity.id) continue
          const known = discovered.get(edge.neighborId)
          const provenance = formatProvenance(edge.note, edge.line)
          if (known !== undefined) {
            if (!known.provenance.includes(provenance)) known.provenance.push(provenance)
            continue
          }
          discovered.set(edge.neighborId, {
            hop,
            via: edge.via,
            confidence: edge.confidence,
            provenance: [provenance],
          })
          next.push(edge.neighborId)
        }
      }
      frontier = next
    }

    const typeFilter =
      opts.types !== undefined && opts.types.length > 0
        ? new Set<EntityType>(opts.types)
        : null
    const withHop: Array<{ hop: number; entry: RelatedEntry }> = []
    for (const [id, hopInfo] of discovered) {
      const neighbor = this.entityById(id)
      if (neighbor === null) continue // dangling mention target — not presentable
      if (typeFilter !== null && !typeFilter.has(neighbor.type)) continue
      withHop.push({
        hop: hopInfo.hop,
        entry: {
          via: hopInfo.via,
          entity: neighbor,
          confidence: hopInfo.confidence,
          provenance: [...hopInfo.provenance].sort(),
        },
      })
    }
    withHop.sort(compareByHopViaId)
    const related = withHop.map((h) => h.entry)
    return {
      entity,
      depth,
      related:
        opts.limit !== undefined && opts.limit >= 0
          ? related.slice(0, opts.limit)
          : related,
      store,
    }
  }

  async get(name: string): Promise<GraphEntity | null> {
    return this.resolveEntity(name)
  }

  /**
   * Entity lookup with the mention/relation counts the MCP graph_get tool
   * reports. Null when the name resolves to nothing.
   */
  async detail(name: string): Promise<EntityDetail | null> {
    const entity = this.resolveEntity(name)
    if (entity === null) return null
    const mentionCount = (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM mentions WHERE entity_id = ?')
        .get(entity.id) as { n: number }
    ).n
    const relationCount = (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM relations WHERE subject = ? OR object = ?')
        .get(entity.id, entity.id) as { n: number }
    ).n
    return { entity, mentionCount, relationCount }
  }

  async export(): Promise<{ nodes: GraphEntity[]; edges: GraphRelation[] }> {
    const nodes = (
      this.db.prepare('SELECT * FROM entities ORDER BY id').all() as EntityRow[]
    ).map(rowToEntity)
    const edges = (
      this.db
        .prepare(
          'SELECT subject, predicate, object, note_id, line, confidence FROM relations ORDER BY subject, predicate, object, note_id, line',
        )
        .all() as RelationRow[]
    ).map(rowToRelation)
    return { nodes, edges }
  }

  /**
   * Every mention row with its note attribution — the eval harness compares
   * this against gold mention labels (provenance included).
   */
  listMentions(): GraphMention[] {
    const rows = this.db
      .prepare(
        'SELECT entity_id, note_id, line, signal, confidence FROM mentions ORDER BY note_id, line, entity_id, signal',
      )
      .all() as MentionRow[]
    return rows.map((row) => {
      if (!isValidMentionSignal(row.signal)) {
        throw new Error(`graph store: corrupt mention row — unknown signal: ${row.signal}`)
      }
      return {
        entity: row.entity_id,
        note: row.note_id,
        line: row.line,
        signal: row.signal,
        confidence: row.confidence,
      }
    })
  }

  // --- extraction seam -----------------------------------------------------
  // Write model the extractor PR builds on: entities are upserted (several
  // signals may describe one id); mentions and relations are recorded with
  // confidence and note+line provenance on every row. Mentions must reference
  // an ingested entity (FK-enforced); relations must reference both ends.

  upsertEntity(input: EntityInput): void {
    assertValidEntityInput(input)
    const existing = this.entityById(input.id)
    if (existing === null) {
      this.db
        .prepare(
          'INSERT INTO entities (id, type, name, aliases, present, confidence) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(
          input.id,
          input.type,
          input.name,
          JSON.stringify(unionAliases([], input.aliases ?? [])),
          (input.present ?? true) ? 1 : 0,
          input.confidence,
        )
      return
    }
    const merged = mergeEntity(existing, input)
    this.db
      .prepare(
        'UPDATE entities SET type = ?, name = ?, aliases = ?, present = ?, confidence = ? WHERE id = ?',
      )
      .run(
        merged.type,
        merged.name,
        JSON.stringify(merged.aliases),
        merged.present ? 1 : 0,
        merged.confidence,
        merged.id,
      )
  }

  recordMention(mention: GraphMention): void {
    assertValidMention(mention)
    this.db
      .prepare(
        'INSERT INTO mentions (entity_id, note_id, line, signal, confidence) VALUES (?, ?, ?, ?, ?)',
      )
      .run(mention.entity, mention.note, mention.line, mention.signal, mention.confidence)
  }

  recordRelation(relation: GraphRelation): void {
    assertValidRelation(relation)
    this.db
      .prepare(
        'INSERT INTO relations (subject, predicate, object, note_id, line, confidence) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(
        relation.subject,
        relation.predicate,
        relation.object,
        relation.note,
        relation.line,
        relation.confidence,
      )
  }

  // --- internals ------------------------------------------------------------

  private rebuild(
    storeDir: string,
    files: StoreFile[],
    builtAt: string,
  ): { entities: number; mentions: number; relations: number } {
    return this.db.transaction(() => {
      // Full deterministic rebuild: every derived row is dropped and
      // re-derived from the Markdown source, so the index stays disposable.
      this.db.prepare('DELETE FROM mentions').run()
      this.db.prepare('DELETE FROM relations').run()
      this.db.prepare('DELETE FROM entities').run()
      const notes = files
        .map((file) => this.readNoteFile(file))
        .filter((note): note is NoteSource => note !== null)
      // Identity before signals: every file becomes its note node first, so
      // a note's own title outranks the phantom name an earlier-walked
      // file's link may have claimed for the same id.
      for (const note of notes) {
        this.upsertEntity({
          id: note.permalink,
          type: 'note',
          name: note.name,
          confidence: 1,
          present: true,
        })
      }
      for (const note of notes) {
        this.ingestExtract(extractNote(note.markdown, note.permalink))
      }
      this.setMeta('built_at', builtAt)
      this.setMeta('store_dir', storeDir)
      return {
        entities: this.countRows('entities'),
        mentions: this.countRows('mentions'),
        relations: this.countRows('relations'),
      }
    })()
  }

  /** Read one file and resolve its note identity (permalink + name). */
  private readNoteFile(file: StoreFile): NoteSource | null {
    const markdown = readFileSync(file.absPath, 'utf8')
    const frontmatter = parseFrontmatter(markdown)
    const stem = basename(file.relPath, extname(file.relPath))
    const permalink = slugify(frontmatter['permalink'] ?? stem)
    if (permalink === '') return null // separator-only file name — unkeyable
    return {
      permalink,
      name: frontmatter['title'] ?? titleCase(stem),
      markdown,
    }
  }

  /**
   * Push one note's extracted rows through the seam. The write API
   * re-merges entities, so claim order stays harmless; every
   * mention/relation endpoint is emitted as an entity in the same extract,
   * keeping the FKs satisfied.
   */
  private ingestExtract(extract: NoteExtract): void {
    for (const entity of extract.entities) this.upsertEntity(entity)
    for (const mention of extract.mentions) {
      this.recordMention({
        entity: mention.entity,
        note: extract.permalink,
        line: mention.line,
        signal: mention.signal,
        confidence: mention.confidence,
      })
    }
    for (const relation of extract.relations) {
      this.recordRelation({
        subject: relation.subject,
        predicate: relation.predicate,
        object: relation.object,
        note: extract.permalink,
        line: relation.line,
        confidence: relation.confidence,
      })
    }
  }

  /**
   * Outgoing edges of one node in the traversal graph: relations
   * (bidirectional, via = the relation's own predicate) and mentions
   * (entity <-> note, via "mentions") — co-mention structure traverses
   * through the note node.
   */
  private edgesFrom(id: string): GraphEdge[] {
    const edges: GraphEdge[] = []
    const relations = this.db
      .prepare(
        'SELECT subject, predicate, object, note_id, line, confidence FROM relations WHERE subject = ? OR object = ?',
      )
      .all(id, id) as RelationRow[]
    for (const row of relations) {
      edges.push({
        via: row.predicate,
        neighborId: row.subject === id ? row.object : row.subject,
        note: row.note_id,
        line: row.line,
        confidence: row.confidence,
      })
    }
    const mentions = this.db
      .prepare(
        'SELECT entity_id, note_id, line, signal, confidence FROM mentions WHERE entity_id = ? OR note_id = ?',
      )
      .all(id, id) as MentionRow[]
    for (const row of mentions) {
      edges.push({
        via: 'mentions',
        neighborId: row.entity_id === id ? row.note_id : row.entity_id,
        note: row.note_id,
        line: row.line,
        confidence: row.confidence,
      })
    }
    return edges
  }

  /** Resolve against permalinks, then titles, then aliases. */
  private resolveEntity(name: string): GraphEntity | null {
    const trimmed = name.trim()
    if (trimmed === '') return null
    const byId = this.entityById(trimmed)
    if (byId !== null) return byId
    const byName = this.db
      .prepare('SELECT * FROM entities WHERE lower(name) = lower(?) ORDER BY id LIMIT 1')
      .get(trimmed) as EntityRow | undefined
    if (byName !== undefined) return rowToEntity(byName)
    const lower = trimmed.toLowerCase()
    const rows = this.db.prepare('SELECT * FROM entities ORDER BY id').all() as EntityRow[]
    for (const row of rows) {
      const entity = rowToEntity(row)
      if (entity.aliases.some((alias) => alias.toLowerCase() === lower)) return entity
    }
    return null
  }

  private entityById(id: string): GraphEntity | null {
    const row = this.db.prepare('SELECT * FROM entities WHERE id = ?').get(id) as
      | EntityRow
      | undefined
    return row === undefined ? null : rowToEntity(row)
  }

  private storeInfo(): StoreInfo {
    const noteCount = (
      this.db
        .prepare("SELECT COUNT(*) AS n FROM entities WHERE type = 'note' AND present = 1")
        .get() as { n: number }
    ).n
    const entityCount = (
      this.db.prepare('SELECT COUNT(*) AS n FROM entities').get() as { n: number }
    ).n
    return {
      path: this.dbPath,
      builtAt: this.getMeta('built_at'),
      noteCount,
      entityCount,
    }
  }

  private getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value)
  }

  private countRows(table: 'entities' | 'mentions' | 'relations'): number {
    return (
      this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }
    ).n
  }
}

function compareByHopViaId(
  a: { hop: number; entry: RelatedEntry },
  b: { hop: number; entry: RelatedEntry },
): number {
  if (a.hop !== b.hop) return a.hop - b.hop
  if (a.entry.via !== b.entry.via) return a.entry.via < b.entry.via ? -1 : 1
  if (a.entry.entity.id !== b.entry.entity.id) {
    return a.entry.entity.id < b.entry.entity.id ? -1 : 1
  }
  return 0
}
