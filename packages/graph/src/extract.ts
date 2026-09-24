// Deterministic extraction rules for the documented memory conventions —
// one pure rule per signal, no LLM, no network calls. Every extracted row
// carries a confidence score, and every mention and relation carries
// note:line provenance. Typing is deliberately conservative: a type is
// asserted only when a convention backs it, because the auto-linker pays
// for wrong types with wrong link suggestions.

import type { EntityType, MentionSignal } from './model.js'
import {
  parseFrontmatterFields,
  type FrontmatterField,
} from './frontmatter.js'
import { slugify, titleCase } from './slug.js'

// AGENTS.md: "- relates_to [[Portable Knowledge Layer]]" — one lowercase
// verb, one wikilink target, nothing else on the line. The predicate
// vocabulary stays open (AGENTS.md documents one verb; more may exist).
export const RELATION = /^- ([a-z_]+) \[\[([^\]]+)\]\]\s*$/

// AGENTS.md: "Link to notes with [[wikilinks]]" — target plus an optional
// display alias ([[Target|Alias]]).
export const WIKILINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g

// AGENTS.md: "Observations are one-liners with a `[category]` prefix:
// `- [decision] Chose basic-memory over the official MCP memory server`."
export const OBSERVATION = /^- \[([a-z-]+)\]\s+(.+)$/

// Subject types a convention can assert, by observation category and by
// frontmatter `type` value (both lowercase). Anything else stays untyped —
// a mention with no type claim.
export const SUBJECT_TYPES: Readonly<Record<string, EntityType>> = {
  decision: 'decision',
  person: 'person',
  project: 'project',
  tool: 'tool',
  date: 'date',
}

// ISO dates (YYYY-MM-DD) in observations and frontmatter. Guards keep
// slug fragments and runs out: no letter/digit/hyphen before, no digit or
// hyphen after (so `2026-09-245`, `2026-09-24-standup`, and `id-2026-09-24`
// do not match, while `2026-09-24T10:00` still yields its date part).
export const ISO_DATE = /(?<![\dA-Za-z-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g

/** Confidence of a date found by pattern alone (no `[date]` category). */
export const DATE_PATTERN_CONFIDENCE = 0.9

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

  // The note's own self-declaration comes first: a frontmatter type wins
  // type ties against later claims about the same id.
  absorb(frontmatterExtract(permalink, parseFrontmatterFields(markdown)))

  for (const [index, rawLine] of markdown.split('\n').entries()) {
    const line = stripLineEnding(rawLine).trim()
    const relation = RELATION.exec(line)
    if (relation !== null) {
      absorb(relationLine(relation, permalink, index + 1))
      continue
    }
    const observation = OBSERVATION.exec(line)
    if (observation !== null) {
      absorb(observationLine(observation, index + 1))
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
  const byId = new Map<string, RawEntity>()
  const mentions: RawMention[] = []
  for (const match of line.matchAll(WIKILINK)) {
    const raw = (match[1] ?? '').trim()
    const target = slugify(raw)
    if (target === '') continue
    const alias = (match[2] ?? '').trim()
    const existing = byId.get(target)
    if (existing === undefined) {
      byId.set(target, {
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
    } else if (alias !== '') {
      // Same target again on this line — union the display alias so the
      // link's alias is never dropped by the per-line dedupe.
      const aliases = new Set(existing.aliases ?? [])
      aliases.add(alias)
      existing.aliases = [...aliases]
    }
  }
  return { entities: [...byId.values()], mentions, relations: [] }
}

/**
 * Observation line: the category types the nameable tokens on the line —
 * wikilink targets and ISO dates. A known category asserts its subject
 * type at full confidence; an unknown category yields mentions with no
 * type claim (phantom-note claims, like plain wikilinks).
 */
function observationLine(
  observation: RegExpExecArray,
  lineNumber: number,
): LineExtract {
  const category = observation[1] ?? ''
  const text = (observation[2] ?? '').trim()
  const type = SUBJECT_TYPES[category]
  const byId = new Map<string, RawEntity>()
  const dates: RawEntity[] = []
  const mentions: RawMention[] = []

  for (const match of text.matchAll(WIKILINK)) {
    const raw = (match[1] ?? '').trim()
    const target = slugify(raw)
    if (target === '') continue
    const alias = (match[2] ?? '').trim()
    const existing = byId.get(target)
    if (existing === undefined) {
      const claim: RawEntity = {
        id: target,
        type: type ?? 'note', // unknown category → mention with no type claim
        name: raw,
        ...(alias === '' ? {} : { aliases: [alias] }),
        // No convention here says a note file exists — every
        // observation-sourced claim is a phantom until the identity pass
        // (real files) marks it present.
        present: false,
        confidence: 1,
      }
      byId.set(target, claim)
      mentions.push({
        entity: target,
        line: lineNumber,
        signal: 'observation',
        confidence: 1,
      })
    } else if (alias !== '') {
      const aliases = new Set(existing.aliases ?? [])
      aliases.add(alias)
      existing.aliases = [...aliases]
    }
  }

  // Dates scan the line with wikilink spans removed, so a date inside a
  // link is never double-extracted.
  const dateSeen = new Set<string>()
  for (const match of text.replace(WIKILINK, ' ').matchAll(ISO_DATE)) {
    const date = match[0]
    if (!isPlausibleDate(date) || dateSeen.has(date)) continue
    dateSeen.add(date)
    const backed = type === 'date'
    dates.push({
      id: date,
      type: 'date',
      name: date,
      present: true,
      confidence: backed ? 1 : DATE_PATTERN_CONFIDENCE,
    })
    mentions.push({
      entity: date,
      line: lineNumber,
      signal: backed ? 'observation' : 'date-pattern',
      confidence: backed ? 1 : DATE_PATTERN_CONFIDENCE,
    })
  }
  return { entities: [...byId.values(), ...dates], mentions, relations: [] }
}

/**
 * Frontmatter signal (parsed when present, never required): `type` upgrades
 * the note to a subject type — the self-mention carries the field's line as
 * the claim's provenance; `tags` union into the note's aliases; and
 * `created`/`modified` anchor date entities at date-pattern confidence.
 */
function frontmatterExtract(
  permalink: string,
  fields: Record<string, FrontmatterField>,
): LineExtract {
  const entities: RawEntity[] = []
  const mentions: RawMention[] = []

  const typeField = fields['type']
  const tagsField = fields['tags']
  const aliases = tagsField === undefined ? [] : parseTagsValue(tagsField.value)
  const title = fields['title']?.value
  const name = title ?? titleCase(permalink)
  // The type lookup and the field's provenance line are consumed in the
  // same branch, so the claim is always backed by the field it cites.
  const type = typeField === undefined ? undefined : SUBJECT_TYPES[typeField.value.trim().toLowerCase()]

  if (typeField !== undefined && type !== undefined) {
    entities.push({
      id: permalink,
      type,
      name,
      ...(aliases.length > 0 ? { aliases } : {}),
      present: true,
      confidence: 1,
    })
    mentions.push({
      entity: permalink,
      line: typeField.line,
      signal: 'frontmatter',
      confidence: 1,
    })
  } else if (aliases.length > 0) {
    entities.push({
      id: permalink,
      type: 'note',
      name,
      aliases,
      present: true,
      confidence: 1,
    })
  }

  for (const key of ['created', 'modified'] as const) {
    const field = fields[key]
    if (field === undefined) continue
    for (const match of field.value.matchAll(ISO_DATE)) {
      const date = match[0]
      if (!isPlausibleDate(date)) continue
      entities.push({
        id: date,
        type: 'date',
        name: date,
        present: true,
        confidence: DATE_PATTERN_CONFIDENCE,
      })
      mentions.push({
        entity: date,
        line: field.line,
        signal: 'date-pattern',
        confidence: DATE_PATTERN_CONFIDENCE,
      })
    }
  }
  return { entities, mentions, relations: [] }
}

function parseTagsValue(joined: string): string[] {
  return joined.split(',').filter((tag) => tag !== '')
}

/** Calendar-plausibility: month 01–12, day 01–31. Nothing fancier in v1. */
function isPlausibleDate(date: string): boolean {
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  return month >= 1 && month <= 12 && day >= 1 && day <= 31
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
    String(entity.confidence), // 0.9 pattern and 1.0 backed dates differ
  ].join('|')
}

function stripLineEnding(rawLine: string): string {
  return rawLine.replace(/\r$/, '')
}
