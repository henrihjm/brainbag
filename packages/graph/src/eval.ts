// Eval harness: runs the real pipeline (extractors → SqliteGraphStore.build)
// over a Markdown corpus and compares the resulting index against
// hand-derived gold labels. Precision is the gated metric (the auto-linker
// pays for false links, not missed ones); recall is reported, not gated.
//
// Labeling convention (fixtures/README.md): gold describes the correct FINAL
// index — entity type is the single most specific claim consistent across the
// corpus; mentions compare as (note, entity, signal) sets; relations compare
// as (note, subject, predicate, object) sets. Line numbers and confidence are
// provenance, not labels.

import { readFileSync } from 'node:fs'
import { basename, extname, join, resolve } from 'node:path'

import { z } from 'zod'

import { isValidEntityType, isValidMentionSignal } from './store.js'
import { SqliteGraphStore } from './store.js'
import type {
  EntityType,
  GraphEntity,
  GraphMention,
  GraphRelation,
  MentionSignal,
} from './model.js'
import { ENTITY_TYPES } from './model.js'
import { parseFrontmatter } from './frontmatter.js'
import { slugify } from './slug.js'
import { walkMarkdownFiles } from './walk.js'

/** Overall-precision floor CI gates on (spec: 0.9). */
export const PRECISION_FLOOR = 0.9

/** Anti-vacuous guards: an eval cannot pass on a trivially small gold set. */
export interface EvalGuards {
  minGoldEntities: number
  minGoldRelations: number
}

export const DEFAULT_GUARDS: EvalGuards = { minGoldEntities: 50, minGoldRelations: 25 }

/** Gold labels for one note. Types and signals are validated by loadGold. */
export interface GoldNote {
  file?: string
  entities: Array<{ id: string; type: EntityType }>
  mentions: Array<{ entity: string; signal: MentionSignal }>
  relations: Array<{ subject: string; predicate: string; object: string }>
}

export interface Gold {
  meta?: Record<string, unknown>
  notes: Record<string, GoldNote>
}

/** Everything one eval comparison needs from the built index. */
export interface BuiltGraph {
  nodes: GraphEntity[]
  edges: GraphRelation[]
  mentions: GraphMention[]
}

export interface PrecisionRecall {
  truePositives: number
  extracted: number
  gold: number
  precision: number
  recall: number
}

export interface EntityMetrics {
  overall: PrecisionRecall
  byType: Record<EntityType, PrecisionRecall>
}

export interface EvalMetrics {
  entities: EntityMetrics
  relations: PrecisionRecall
  mentions: PrecisionRecall
  /** Entities + relations + mentions pooled — the gated number. */
  overall: PrecisionRecall
}

export interface EvalParity {
  /** Walked notes with no gold entry (unlabeled corpus). */
  unlabeled: string[]
  /** Gold entries with no matching walked note. */
  orphan: string[]
  ok: boolean
}

export interface EvalDiff {
  kind:
    | 'missing-entity'
    | 'extra-entity'
    | 'wrong-type'
    | 'missing-mention'
    | 'extra-mention'
    | 'missing-relation'
    | 'extra-relation'
  detail: string
}

export interface EvalOutcome {
  metrics: EvalMetrics
  parity: EvalParity
  diffs: EvalDiff[]
  gold: Gold
  /** Gold counts the guards consume. */
  goldEntityCount: number
  goldRelationCount: number
  noteCount: number
}

export interface GateResult {
  passes: boolean
  failures: string[]
}

export class EvalGoldError extends Error {}

// --- gold loading -----------------------------------------------------------

const goldNoteSchema = z.object({
  file: z.string().optional(),
  entities: z.array(z.object({ id: z.string().min(1), type: z.string().min(1) })),
  mentions: z.array(z.object({ entity: z.string().min(1), signal: z.string().min(1) })),
  relations: z.array(
    z.object({ subject: z.string().min(1), predicate: z.string().min(1), object: z.string().min(1) }),
  ),
})

const goldFileSchema = z.object({
  meta: z.record(z.string(), z.unknown()).optional(),
  notes: z.record(z.string(), goldNoteSchema),
})

/** Parse + semantically validate a gold file. Throws EvalGoldError on drift. */
export function loadGold(goldPath: string): Gold {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(goldPath, 'utf8'))
  } catch (cause) {
    throw new EvalGoldError(`eval: cannot read gold labels at ${goldPath}`, { cause })
  }
  const parsed = goldFileSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ')
    throw new EvalGoldError(`eval: gold labels do not match the schema at ${goldPath} — ${issues}`)
  }
  const data = parsed.data
  for (const [key, note] of Object.entries(data.notes)) {
    for (const entity of note.entities) {
      if (!isValidEntityType(entity.type)) {
        throw new EvalGoldError(
          `eval: gold[${key}] — entity ${entity.id} has unknown type "${entity.type}"`,
        )
      }
    }
    for (const mention of note.mentions) {
      if (!isValidMentionSignal(mention.signal)) {
        throw new EvalGoldError(
          `eval: gold[${key}] — mention of ${mention.entity} has unknown signal "${mention.signal}"`,
        )
      }
    }
  }
  // The semantic pass above guarantees every type and signal value; the cast
  // narrows the schema's strings to the branded unions.
  return data as unknown as Gold
}

/**
 * One entity id must have one type across ALL gold notes — a labeling drift
 * here would otherwise silently corrupt per-type precision.
 */
function validateGoldConsistency(gold: Gold): Map<string, EntityType> {
  const byId = new Map<string, EntityType>()
  for (const [key, note] of Object.entries(gold.notes)) {
    for (const entity of note.entities) {
      const known = byId.get(entity.id)
      if (known !== undefined && known !== entity.type) {
        throw new EvalGoldError(
          `eval: gold labels conflict — entity ${entity.id} typed "${known}" and "${entity.type}" (gold[${key}])`,
        )
      }
      byId.set(entity.id, entity.type)
    }
  }
  return byId
}

// --- set comparison ---------------------------------------------------------

const JOINER = '\u0000'

function tuple(...parts: string[]): string {
  return parts.join(JOINER)
}

/**
 * Strict tuple matching: an entity with the right id but the wrong type is
 * BOTH a false positive (what was extracted) and a false negative (what gold
 * asks for) — wrong types must hurt precision, not just recall.
 */
export function evaluateGraph(built: BuiltGraph, gold: Gold): { metrics: EvalMetrics; diffs: EvalDiff[] } {
  validateGoldConsistency(gold)

  const diffs: EvalDiff[] = []

  const goldEntityTuples = new Set<string>()
  for (const note of Object.values(gold.notes)) {
    for (const entity of note.entities) goldEntityTuples.add(tuple(entity.id, entity.type))
  }
  const builtEntityTuples = new Set<string>(
    built.nodes.map((entity) => tuple(entity.id, entity.type)),
  )

  const entityTp = new Set<string>()
  for (const t of goldEntityTuples) if (builtEntityTuples.has(t)) entityTp.add(t)

  // Diffs, keyed by id for readable wrong-type reporting.
  const goldById = new Map<string, EntityType>()
  for (const note of Object.values(gold.notes)) {
    for (const entity of note.entities) goldById.set(entity.id, entity.type)
  }
  const builtById = new Map<string, EntityType>()
  for (const entity of built.nodes) builtById.set(entity.id, entity.type)
  for (const [id, type] of goldById) {
    const builtType = builtById.get(id)
    if (builtType === undefined) {
      diffs.push({ kind: 'missing-entity', detail: `entity ${id}: expected ${type}, not extracted` })
    } else if (builtType !== type) {
      diffs.push({ kind: 'wrong-type', detail: `entity ${id}: expected ${type}, extracted ${builtType}` })
    }
  }
  for (const [id, type] of builtById) {
    if (!goldById.has(id)) {
      diffs.push({ kind: 'extra-entity', detail: `entity ${id}: extracted ${type}, not in gold` })
    }
  }

  const goldMentions = new Set<string>()
  for (const [note, label] of Object.entries(gold.notes)) {
    for (const mention of label.mentions) {
      goldMentions.add(tuple(note, mention.entity, mention.signal))
    }
  }
  const builtMentions = new Set<string>(
    built.mentions.map((mention) => tuple(mention.note, mention.entity, mention.signal)),
  )
  const mentionTp = new Set<string>()
  for (const t of goldMentions) if (builtMentions.has(t)) mentionTp.add(t)
  for (const t of goldMentions) {
    if (!builtMentions.has(t)) {
      const [note, entity, signal] = t.split(JOINER) as [string, string, string]
      diffs.push({ kind: 'missing-mention', detail: `mention ${note}/${entity}/${signal}: expected, not extracted` })
    }
  }
  for (const t of builtMentions) {
    if (!goldMentions.has(t)) {
      const [note, entity, signal] = t.split(JOINER) as [string, string, string]
      diffs.push({ kind: 'extra-mention', detail: `mention ${note}/${entity}/${signal}: extracted, not in gold` })
    }
  }

  const goldRelations = new Set<string>()
  for (const [note, label] of Object.entries(gold.notes)) {
    for (const relation of label.relations) {
      goldRelations.add(tuple(note, relation.subject, relation.predicate, relation.object))
    }
  }
  const builtRelations = new Set<string>(
    built.edges.map((edge) => tuple(edge.note, edge.subject, edge.predicate, edge.object)),
  )
  const relationTp = new Set<string>()
  for (const t of goldRelations) if (builtRelations.has(t)) relationTp.add(t)
  for (const t of goldRelations) {
    if (!builtRelations.has(t)) {
      const [note, subject, predicate, object] = t.split(JOINER) as [string, string, string, string]
      diffs.push({
        kind: 'missing-relation',
        detail: `relation ${note}: ${subject} -[${predicate}]-> ${object}: expected, not extracted`,
      })
    }
  }
  for (const t of builtRelations) {
    if (!goldRelations.has(t)) {
      const [note, subject, predicate, object] = t.split(JOINER) as [string, string, string, string]
      diffs.push({
        kind: 'extra-relation',
        detail: `relation ${note}: ${subject} -[${predicate}]-> ${object}: extracted, not in gold`,
      })
    }
  }

  const entityMetrics = entityMetricsFor(goldEntityTuples, builtEntityTuples)
  const relations = pr(relationTp.size, builtRelations.size, goldRelations.size)
  const mentions = pr(mentionTp.size, builtMentions.size, goldMentions.size)
  const overall = pr(
    entityTp.size + relationTp.size + mentionTp.size,
    builtEntityTuples.size + builtRelations.size + builtMentions.size,
    goldEntityTuples.size + goldRelations.size + goldMentions.size,
  )

  return {
    metrics: { entities: entityMetrics, relations, mentions, overall },
    diffs,
  }
}

function pr(tp: number, extracted: number, gold: number): PrecisionRecall {
  return {
    truePositives: tp,
    extracted,
    gold,
    // An empty predictor on a non-empty gold set must score 0, not n/a —
    // it is the loudest possible failure. 0/0 reads as n/a in reports and
    // cannot pass the guards (minimum gold counts) anyway.
    precision: extracted === 0 ? (gold === 0 ? 1 : 0) : tp / extracted,
    recall: gold === 0 ? 1 : tp / gold,
  }
}

function entityMetricsFor(
  goldTuples: Set<string>,
  builtTuples: Set<string>,
): EntityMetrics {
  const byType = {} as Record<EntityType, PrecisionRecall>
  for (const type of ENTITY_TYPES) {
    let tp = 0
    let extracted = 0
    let gold = 0
    for (const t of goldTuples) if (t.endsWith(JOINER + type)) gold++
    for (const t of builtTuples) {
      if (!t.endsWith(JOINER + type)) continue
      extracted++
      if (goldTuples.has(t)) tp++
    }
    byType[type] = pr(tp, extracted, gold)
  }
  const tp = [...goldTuples].filter((t) => builtTuples.has(t)).length
  return { overall: pr(tp, builtTuples.size, goldTuples.size), byType }
}

// --- corpus / gold parity ---------------------------------------------------

/**
 * Every walked note needs a gold entry and every gold entry needs a walked
 * note — otherwise a fixture added without labels silently shrinks the
 * comparison set. Derives permalinks exactly like the store does
 * (frontmatter `permalink` overrides the slugified file stem).
 */
export function compareCorpusToGold(corpusDir: string, gold: Gold): EvalParity {
  const walked: string[] = []
  for (const file of walkMarkdownFiles(corpusDir)) {
    const stem = basename(file.relPath, extname(file.relPath))
    const permalink = slugify(parseFrontmatter(readFileSync(file.absPath, 'utf8'))['permalink'] ?? stem)
    if (permalink !== '') walked.push(permalink)
  }
  const unlabeled = walked.filter((permalink) => gold.notes[permalink] === undefined).sort()
  const orphan = Object.keys(gold.notes)
    .filter((key) => !walked.includes(key))
    .sort()
  return { unlabeled, orphan, ok: unlabeled.length === 0 && orphan.length === 0 }
}

// --- gate -------------------------------------------------------------------

export function gateCheck(
  outcome: Pick<EvalOutcome, 'metrics' | 'parity' | 'goldEntityCount' | 'goldRelationCount'>,
  guards: EvalGuards,
  precisionFloor: number,
): GateResult {
  const failures: string[] = []
  if (!outcome.parity.ok) {
    failures.push(
      `corpus/gold parity failed — ${outcome.parity.unlabeled.length} unlabeled notes, ${outcome.parity.orphan.length} orphan gold entries`,
    )
  }
  if (outcome.goldEntityCount < guards.minGoldEntities) {
    failures.push(
      `gold entities ${outcome.goldEntityCount} < minimum ${guards.minGoldEntities} — comparison set too small to be meaningful`,
    )
  }
  if (outcome.goldRelationCount < guards.minGoldRelations) {
    failures.push(
      `gold relations ${outcome.goldRelationCount} < minimum ${guards.minGoldRelations} — comparison set too small to be meaningful`,
    )
  }
  const { precision } = outcome.metrics.overall
  if (precision < precisionFloor) {
    failures.push(`overall precision ${formatScore(precision)} < gate ${formatScore(precisionFloor)}`)
  }
  return { passes: failures.length === 0, failures }
}

// --- run + report -----------------------------------------------------------

export interface EvalRunOptions {
  corpus: string
  /** Default: <corpus>/../gold.json — the fixtures layout. */
  gold?: string
}

/** Build the real index over the corpus (in memory) and compare against gold. */
export async function runEval(options: EvalRunOptions): Promise<EvalOutcome> {
  const corpusDir = resolve(options.corpus)
  const goldPath = resolve(options.gold ?? join(corpusDir, '..', 'gold.json'))
  const gold = loadGold(goldPath)

  const store = new SqliteGraphStore({ dbPath: ':memory:' })
  try {
    const report = await store.build(corpusDir)
    const nodes = (await store.export()).nodes
    const edges = (await store.export()).edges
    const mentions = store.listMentions()
    const { metrics, diffs } = evaluateGraph({ nodes, edges, mentions }, gold)
    const parity = compareCorpusToGold(corpusDir, gold)
    // Gold entity/relation counts are global uniques (labels are consistent
    // across notes — validateGoldConsistency threw otherwise).
    const goldEntityCount = new Set(
      Object.values(gold.notes).flatMap((note) => note.entities.map((entity) => entity.id)),
    ).size
    const goldRelationCount = new Set(
      Object.values(gold.notes).flatMap((note) =>
        note.relations.map((relation) => tuple(relation.subject, relation.predicate, relation.object)),
      ),
    ).size
    return { metrics, parity, diffs, gold, goldEntityCount, goldRelationCount, noteCount: report.notes }
  } finally {
    store.close()
  }
}

function formatScore(score: number): string {
  return score.toFixed(3)
}

/** Diff lines shown in a failing report before truncation kicks in. */
export const MAX_REPORTED_DIFFS = 20

export function formatReport(outcome: EvalOutcome, gate: GateResult, precisionFloor: number): string {
  const lines: string[] = []
  const { metrics } = outcome
  lines.push('brainbag graph eval — extraction quality vs gold labels')
  lines.push(`corpus notes: ${outcome.noteCount}  gold notes: ${Object.keys(outcome.gold.notes).length}`)
  lines.push('')
  lines.push(
    `overall   ${row(metrics.overall)}  <- gated (floor ${formatScore(precisionFloor)})`,
  )
  lines.push(`entities  ${row(metrics.entities.overall)}`)
  for (const type of ENTITY_TYPES) {
    lines.push(`  ${type.padEnd(9)}${row(metrics.entities.byType[type])}`)
  }
  lines.push(`relations ${row(metrics.relations)}`)
  lines.push(`mentions  ${row(metrics.mentions)}`)
  lines.push('')
  lines.push(
    `guards: gold entities ${outcome.goldEntityCount}, gold relations ${outcome.goldRelationCount}, ` +
      `parity ${outcome.parity.ok ? 'ok' : 'FAILED'}`,
  )
  if (!outcome.parity.ok) {
    if (outcome.parity.unlabeled.length > 0) {
      lines.push(`  unlabeled notes (walked, no gold entry): ${outcome.parity.unlabeled.join(', ')}`)
    }
    if (outcome.parity.orphan.length > 0) {
      lines.push(`  orphan gold entries (no matching note): ${outcome.parity.orphan.join(', ')}`)
    }
  }
  lines.push('')
  if (gate.passes) {
    lines.push(`gate: PASS — overall precision ${formatScore(metrics.overall.precision)} >= ${formatScore(precisionFloor)}`)
  } else {
    lines.push('gate: FAIL')
    for (const failure of gate.failures) lines.push(`  - ${failure}`)
    if (outcome.diffs.length > 0) {
      lines.push('')
      lines.push(`first ${Math.min(MAX_REPORTED_DIFFS, outcome.diffs.length)} of ${outcome.diffs.length} difference(s):`)
      for (const diff of outcome.diffs.slice(0, MAX_REPORTED_DIFFS)) {
        lines.push(`  - [${diff.kind}] ${diff.detail}`)
      }
    }
  }
  return lines.join('\n') + '\n'
}

function row(metric: PrecisionRecall): string {
  const precision =
    metric.extracted === 0 && metric.gold === 0 ? 'n/a       ' : formatScore(metric.precision)
  const recall = metric.gold === 0 ? 'n/a       ' : formatScore(metric.recall)
  return (
    `precision ${precision} (${metric.truePositives}/${metric.extracted})  ` +
    `recall ${recall} (${metric.truePositives}/${metric.gold})`
  )
}

export function formatReportJson(outcome: EvalOutcome, gate: GateResult, precisionFloor: number): string {
  return (
    JSON.stringify(
      {
        metrics: outcome.metrics,
        parity: outcome.parity,
        gate,
        precisionFloor,
        goldEntityCount: outcome.goldEntityCount,
        goldRelationCount: outcome.goldRelationCount,
        noteCount: outcome.noteCount,
        diffs: outcome.diffs,
      },
      null,
      2,
    ) + '\n'
  )
}
