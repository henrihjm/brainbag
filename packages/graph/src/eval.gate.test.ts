// The precision gate over the committed fixture corpus — the CI-facing
// proof that extraction meets the 0.9 bar AND that the gate can fail.
// Degradation tests mutate the built graph or a temp corpus copy (never
// the committed gold labels or fixtures).

import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { evalCommand } from './cli.js'
import {
  DEFAULT_GUARDS,
  PRECISION_FLOOR,
  evaluateGraph,
  gateCheck,
  runEval,
} from './eval.js'
import type { BuiltGraph } from './eval.js'
import { SqliteGraphStore } from './store.js'

const CORPUS_DIR = fileURLToPath(new URL('../fixtures/corpus', import.meta.url))
const GOLD_PATH = fileURLToPath(new URL('../fixtures/gold.json', import.meta.url))

// Exact counts are a conscious tripwire: adding or relabeling fixtures must
// update these expectations in the same commit as the gold labels.
const EXPECTED_GOLD = { notes: 32, entities: 52, relations: 28, comparisons: 199 }

/** The real pipeline's rows, for degradation experiments. */
async function builtRows(corpusDir: string = CORPUS_DIR): Promise<BuiltGraph> {
  const store = new SqliteGraphStore({ dbPath: ':memory:' })
  try {
    await store.build(corpusDir)
    return {
      nodes: (await store.export()).nodes,
      edges: (await store.export()).edges,
      mentions: store.listMentions(),
    }
  } finally {
    store.close()
  }
}

describe('eval gate over the committed fixtures', () => {
  it('meets the 0.9 precision gate through the real pipeline', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    const gate = gateCheck(outcome, DEFAULT_GUARDS, PRECISION_FLOOR)
    expect(outcome.parity).toEqual({ unlabeled: [], orphan: [], ok: true })
    expect(outcome.noteCount).toBe(EXPECTED_GOLD.notes)
    expect(outcome.goldEntityCount).toBe(EXPECTED_GOLD.entities)
    expect(outcome.goldRelationCount).toBe(EXPECTED_GOLD.relations)
    expect(outcome.metrics.overall.truePositives).toBe(EXPECTED_GOLD.comparisons)
    expect(outcome.metrics.overall.precision).toBeGreaterThanOrEqual(PRECISION_FLOOR)
    expect(gate.passes).toBe(true)
  })

  it('is not vacuous — gold exceeds the anti-vacuity guard minimums', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    expect(outcome.goldEntityCount).toBeGreaterThanOrEqual(DEFAULT_GUARDS.minGoldEntities)
    expect(outcome.goldRelationCount).toBeGreaterThanOrEqual(DEFAULT_GUARDS.minGoldRelations)
    expect(Object.keys(outcome.gold.notes).length).toBeGreaterThanOrEqual(30)
  })

  it('reports per-type numbers for every entity type', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    for (const [type, metric] of Object.entries(outcome.metrics.entities.byType)) {
      expect(metric.gold, `gold count for ${type}`).toBeGreaterThan(0)
      expect(metric.precision, `precision for ${type}`).toBeGreaterThanOrEqual(PRECISION_FLOOR)
    }
    expect(outcome.metrics.relations.precision).toBeGreaterThanOrEqual(PRECISION_FLOOR)
    expect(outcome.metrics.mentions.precision).toBeGreaterThanOrEqual(PRECISION_FLOOR)
  })
})

describe('the gate can fail', () => {
  it('fails when entity typing collapses to note', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    const degraded = await builtRows()
    // Simulate the extractor losing every convention-backed type.
    degraded.nodes = degraded.nodes.map((node) => ({ ...node, type: 'note' as const }))
    const { metrics } = evaluateGraph(degraded, outcome.gold)
    expect(metrics.overall.precision).toBeLessThan(PRECISION_FLOOR)
    const gate = gateCheck({ ...outcome, metrics }, DEFAULT_GUARDS, PRECISION_FLOOR)
    expect(gate.passes).toBe(false)
    expect(gate.failures.some((f) => f.includes('overall precision'))).toBe(true)
  })

  it('fails when a greedy linker injects false entities', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    const degraded = await builtRows()
    for (let i = 0; i < 30; i++) {
      const id = `junk-entity-${i}`
      degraded.nodes.push({ id, type: 'note', name: id, aliases: [], present: false, confidence: 1 })
      degraded.mentions.push({ entity: id, note: 'index', line: 1, signal: 'wikilink', confidence: 1 })
    }
    const { metrics } = evaluateGraph(degraded, outcome.gold)
    expect(metrics.overall.precision).toBeLessThan(PRECISION_FLOOR)
    const gate = gateCheck({ ...outcome, metrics }, DEFAULT_GUARDS, PRECISION_FLOOR)
    expect(gate.passes).toBe(false)
  })

  it('fails on an empty predictor with precision 0', async () => {
    const outcome = await runEval({ corpus: CORPUS_DIR, gold: GOLD_PATH })
    const { metrics } = evaluateGraph({ nodes: [], edges: [], mentions: [] }, outcome.gold)
    expect(metrics.overall.precision).toBe(0)
    const gate = gateCheck({ ...outcome, metrics }, DEFAULT_GUARDS, PRECISION_FLOOR)
    expect(gate.passes).toBe(false)
  })

  it('exits nonzero with a failing report through the CLI (junk links in a temp corpus)', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'graph-eval-fail-'))
    const corpusCopy = join(tmp, 'corpus')
    cpSync(CORPUS_DIR, corpusCopy, { recursive: true })
    // 100 junk links: precision 199/(199+100) ≈ 0.66 — far below the gate.
    const junk = Array.from(
      { length: 100 },
      (_, i) => `Junk link [[junk-target-${i}]].`,
    ).join('\n')
    writeFileSync(join(corpusCopy, 'Junk Farm.md'), `# Junk Farm\n\n${junk}\n`)
    const result = await evalCommand({
      corpus: corpusCopy,
      gold: GOLD_PATH,
      format: 'table',
      precisionFloor: PRECISION_FLOOR,
    })
    expect(result.code).toBe(1)
    expect(result.stream).toBe('stdout')
    expect(result.output).toContain('gate: FAIL')
    expect(result.output).toContain('overall precision')
    expect(result.output).toContain('difference(s)')
  })

  it('exits nonzero on corpus/gold parity drift through the CLI', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'graph-eval-parity-'))
    const corpusCopy = join(tmp, 'corpus')
    cpSync(CORPUS_DIR, corpusCopy, { recursive: true })
    // Rename one gold key: its note walks unlabeled and the new key is orphaned.
    const gold = JSON.parse(readFileSync(GOLD_PATH, 'utf8')) as {
      notes: Record<string, unknown>
      meta?: unknown
    }
    const keys = Object.keys(gold.notes)
    gold.notes['renamed-away'] = gold.notes[keys[0] as string]
    delete gold.notes[keys[0] as string]
    const tamperedGold = join(tmp, 'gold.json')
    writeFileSync(tamperedGold, JSON.stringify(gold, null, 2))
    const result = await evalCommand({
      corpus: corpusCopy,
      gold: tamperedGold,
      format: 'table',
      precisionFloor: PRECISION_FLOOR,
    })
    expect(result.code).toBe(1)
    expect(result.output).toContain('gate: FAIL')
    expect(result.output).toContain('parity failed')
  })

  it('exits nonzero with a stderr error when gold labels are missing', async () => {
    const result = await evalCommand({
      corpus: CORPUS_DIR,
      gold: '/nonexistent/gold.json',
      format: 'table',
      precisionFloor: PRECISION_FLOOR,
    })
    expect(result.code).toBe(1)
    expect(result.stream).toBe('stderr')
    expect(result.output).toContain('cannot read gold labels')
  })
})

describe('the eval CLI report surface', () => {
  it('passes with a readable table report at the default floor', async () => {
    const result = await evalCommand({
      corpus: CORPUS_DIR,
      gold: GOLD_PATH,
      format: 'table',
      precisionFloor: PRECISION_FLOOR,
    })
    expect(result.code).toBe(0)
    expect(result.stream).toBe('stdout')
    expect(result.output).toContain('gate: PASS')
    expect(result.output).toContain('overall')
    expect(result.output).toContain('relations')
    expect(result.output).toContain('mentions')
  })

  it('emits a machine-readable json report', async () => {
    const result = await evalCommand({
      corpus: CORPUS_DIR,
      gold: GOLD_PATH,
      format: 'json',
      precisionFloor: PRECISION_FLOOR,
    })
    expect(result.code).toBe(0)
    const parsed = JSON.parse(result.output) as {
      metrics: { overall: { precision: number } }
      gate: { passes: boolean }
      diffs: unknown[]
    }
    expect(parsed.gate.passes).toBe(true)
    expect(parsed.metrics.overall.precision).toBeGreaterThanOrEqual(PRECISION_FLOOR)
    expect(parsed.diffs).toEqual([])
  })
})
