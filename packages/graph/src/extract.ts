// Deterministic extraction rules for the documented memory conventions —
// one pure rule per signal, no LLM, no network calls. Every extracted row
// carries a confidence score, and every mention and relation carries
// note:line provenance. Typing is deliberately conservative: a type is
// asserted only when a convention backs it, because the auto-linker pays
// for wrong types with wrong link suggestions.

import type { EntityType, MentionSignal } from './model.js'
import { slugify } from './slug.js'

// AGENTS.md: "- relates_to [[Portable Knowledge Layer]]" — one lowercase
// verb, one wikilink target, nothing else on the line. The predicate
// vocabulary stays open (AGENTS.md documents one verb; more may exist).
export const RELATION = /^- ([a-z_]+) \[\[([^\]]+)\]\]\s*$/

// AGENTS.md: "Link to notes with [[wikilinks]]" — target plus an optional
// display alias ([[Target|Alias]]).
export const WIKILINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g

/** One extraction claim about an entity, in EntityInput shape. */
export interface RawEntity {
  id: string
  type: EntityType
  name: string
  aliases?: readonly string[]
  present?: boolean
  confidence: number
}

/** One mention row; the note permalink is supplied by the caller. */
export interface RawMention {
  entity: string
  /** 1-based line in the note file — provenance. */
  line: number
  signal: MentionSignal
  confidence: number
}

/** One relation row; the note permalink is supplied by the caller. */
export interface RawRelation {
  subject: string
  predicate: string
  object: string
  /** 1-based line in the note file — provenance. */
  line: number
  confidence: number
}

/** Everything one note contributes to the graph in one pure pass. */
export interface NoteExtract {
  permalink: string
  entities: RawEntity[]
  mentions: RawMention[]
  relations: RawRelation[]
}

interface LineExtract {
  entities: RawEntity[]
  mentions: RawMention[]
  relations: RawRelation[]
}

const EMPTY_LINE: LineExtract = { entities: [], mentions: [], relations: [] }

/**
 * Extract a note's contribution to the graph. Pure: the same markdown and
 * permalink always yield the same rows, in the same order — frontmatter
 * claims first (the note's own self-declaration wins type ties), then line
 * claims in file order.
 */
export function extractNote(markdown: string, permalink: string): NoteExtract {
  const entities: RawEntity[] = []
  const mentions: RawMention[] = []
  const relations: RawRelation[] = []
  const seenClaims = new Set<string>()

  const absorb = (found: LineExtract): void => {
    for (const candidate of found.entities) {
      const key = claimKey(candidate)
      if (!seenClaims.has(key)) {
        seenClaims.add(key)
        entities.push(candidate)
      }
    }
    mentions.push(...found.mentions)
    relations.push(...found.relations)
  }

  for (const [index, rawLine] of markdown.split('\n').entries()) {
    const line = stripLineEnding(rawLine).trim()
    const relation = RELATION.exec(line)
    if (relation !== null) {
      absorb(relationLine(relation, permalink, index + 1))
      continue
    }
    absorb(wikilinkLine(line, index + 1))
  }
  return { permalink, entities, mentions, relations }
}

/** Relation line: the host note relates to the target with the verb. */
function relationLine(
  relation: RegExpExecArray,
  permalink: string,
  lineNumber: number,
): LineExtract {
  const predicate = relation[1] ?? ''
  const raw = (relation[2] ?? '').trim()
  const pipe = raw.indexOf('|')
  const target = pipe === -1 ? raw : raw.slice(0, pipe).trim()
  const alias = pipe === -1 ? '' : raw.slice(pipe + 1).trim()
  const object = slugify(target)
  if (predicate === '' || object === '') return EMPTY_LINE
  return {
    entities: [
      {
        id: object,
        type: 'note',
        name: target,
        ...(alias === '' ? {} : { aliases: [alias] }),
        // A relation target referenced by nothing but this line is a
        // phantom note until its own file shows up (present ORs in the seam).
        present: false,
        confidence: 1,
      },
    ],
    mentions: [
      { entity: object, line: lineNumber, signal: 'relation', confidence: 1 },
    ],
    relations: [
      { subject: permalink, predicate, object, line: lineNumber, confidence: 1 },
    ],
  }
}

/** Plain wikilinks on a line: phantom-note claims plus wikilink mentions. */
function wikilinkLine(line: string, lineNumber: number): LineExtract {
  const entities: RawEntity[] = []
  const mentions: RawMention[] = []
  const seen = new Set<string>()
  for (const match of line.matchAll(WIKILINK)) {
    const raw = (match[1] ?? '').trim()
    const target = slugify(raw)
    if (target === '' || seen.has(target)) continue
    seen.add(target)
    const alias = (match[2] ?? '').trim()
    entities.push({
      id: target,
      type: 'note',
      name: raw,
      ...(alias === '' ? {} : { aliases: [alias] }),
      present: false,
      confidence: 1,
    })
    mentions.push({
      entity: target,
      line: lineNumber,
      signal: 'wikilink',
      confidence: 1,
    })
  }
  return { entities, mentions, relations: [] }
}

/**
 * Claims are deduped per note: identical claims (same id, type, presence,
 * and aliases) from several lines collapse into one row — the seam's merge
 * semantics then reconcile the distinct shapes that remain.
 */
function claimKey(entity: RawEntity): string {
  return [
    entity.id,
    entity.type,
    entity.present === false ? 'absent' : 'present',
    JSON.stringify([...(entity.aliases ?? [])]),
  ].join('|')
}

function stripLineEnding(rawLine: string): string {
  return rawLine.replace(/\r$/, '')
}
