// Unit tests for the eval harness: set-based metrics math, gold-label
// validation, corpus/gold parity, and gate logic — over tiny synthetic
// inputs. The committed-fixture gate lives in eval.gate.test.ts.

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  EvalGoldError,
  compareCorpusToGold,
  evaluateGraph,
  gateCheck,
  loadGold,
} from './eval.js'
import type { BuiltGraph, Gold } from './eval.js'

function builtGraph(): BuiltGraph {
  return {
    nodes: [
      { id: 'mira-chen', type: 'person', name: 'Mira Chen', aliases: [], present: true, confidence: 1 },
      { id: 'basic-memory', type: 'tool', name: 'Basic Memory', aliases: [], present: true, confidence: 1 },
    ],
    edges: [
      { subject: 'mira-chen', predicate: 'relates_to', object: 'basic-memory', note: 'mira-chen', line: 5, confidence: 1 },
    ],
    mentions: [
      { entity: 'basic-memory', note: 'mira-chen', line: 5, signal: 'wikilink', confidence: 1 },
    ],
  }
}

function gold(): Gold {
  return {
    notes: {
      'mira-chen': {
        entities: [
          { id: 'mira-chen', type: 'person' },
          { id: 'basic-memory', type: 'tool' },
        ],
        mentions: [{ entity: 'basic-memory', signal: 'wikilink' }],
        relations: [{ subject: 'mira-chen', predicate: 'relates_to', object: 'basic-memory' }],
      },
    },
  }
}

/** Write gold JSON to a temp file and load it through the real validator. */
function loadGoldJson(json: string): Gold {
  const dir = mkdtempSync(join(tmpdir(), 'graph-gold-'))
  const path = join(dir, 'gold.json')
  writeFileSync(path, json)
  return loadGold(path)
}

describe('evaluateGraph', () => {
  it('scores a perfect match as precision and recall 1', () => {
    const { metrics, diffs } = evaluateGraph(builtGraph(), gold())
    expect(metrics.overall).toMatchObject({ truePositives: 4, precision: 1, recall: 1 })
    expect(diffs).toEqual([])
  })

  it('counts an extra extraction as a precision loss with a diff', () => {
    const built = builtGraph()
    built.nodes.push({ id: 'junk', type: 'note', name: 'Junk', aliases: [], present: false, confidence: 1 })
    built.mentions.push({ entity: 'junk', note: 'mira-chen', line: 6, signal: 'wikilink', confidence: 1 })
    const { metrics, diffs } = evaluateGraph(built, gold())
    expect(metrics.overall.extracted).toBe(6)
    expect(metrics.overall.truePositives).toBe(4)
    expect(metrics.overall.precision).toBeCloseTo(4 / 6)
    expect(metrics.overall.recall).toBe(1)
    expect(diffs.map((d) => d.kind)).toEqual(['extra-entity', 'extra-mention'])
  })

  it('counts a missing gold label as a recall loss with a diff', () => {
    const built = builtGraph()
    built.edges = []
    const g = gold()
    g.notes['mira-chen']!.mentions.push({ entity: 'jonas-weber', signal: 'wikilink' })
    const { metrics, diffs } = evaluateGraph(built, g)
    expect(metrics.overall.recall).toBeLessThan(1)
    expect(diffs.some((d) => d.kind === 'missing-mention' && d.detail.includes('jonas-weber'))).toBe(true)
  })

  it('treats a wrong type as both a false positive and a false negative', () => {
    const built = builtGraph()
    built.nodes = built.nodes.map((node) =>
      node.id === 'basic-memory' ? { ...node, type: 'note' as const } : node,
    )
    const { metrics, diffs } = evaluateGraph(built, gold())
    // The (basic-memory, tool) entity tuple is gone (FP) and its gold tuple
    // is unmet (FN). Mentions and relations don't re-check types.
    expect(metrics.overall.extracted).toBe(4)
    expect(metrics.overall.gold).toBe(4)
    expect(metrics.overall.truePositives).toBe(3)
    expect(metrics.overall.precision).toBe(0.75)
    expect(metrics.overall.recall).toBe(0.75)
    expect(diffs).toEqual([
      { kind: 'wrong-type', detail: 'entity basic-memory: expected tool, extracted note' },
    ])
    // The type loss still shows in per-type rows: tool recall 0, note precision 0.
    expect(metrics.entities.byType['tool']!.recall).toBe(0)
    expect(metrics.entities.byType['note']!.precision).toBe(0)
  })

  it('compares mentions as (note, entity, signal) sets, not rows', () => {
    const built = builtGraph()
    built.mentions.push({ entity: 'basic-memory', note: 'mira-chen', line: 7, signal: 'wikilink', confidence: 1 })
    const { metrics } = evaluateGraph(built, gold())
    expect(metrics.mentions).toMatchObject({ truePositives: 1, extracted: 1, gold: 1, precision: 1, recall: 1 })
  })

  it('scores an empty predictor against a non-empty gold as precision 0', () => {
    const empty: BuiltGraph = { nodes: [], edges: [], mentions: [] }
    const { metrics } = evaluateGraph(empty, gold())
    expect(metrics.overall.precision).toBe(0)
    expect(metrics.overall.recall).toBe(0)
  })
})

describe('gold validation', () => {
  it('rejects the same entity typed two ways across notes', () => {
    const g = gold()
    g.notes['other-note'] = {
      entities: [{ id: 'basic-memory', type: 'person' }],
      mentions: [],
      relations: [],
    }
    expect(() => evaluateGraph(builtGraph(), g)).toThrow(EvalGoldError)
    expect(() => evaluateGraph(builtGraph(), g)).toThrow(/basic-memory/)
  })

  it('rejects unknown entity types and mention signals at load time', () => {
    const badType = JSON.stringify({
      notes: { a: { entities: [{ id: 'x', type: 'widget' }], mentions: [], relations: [] } },
    })
    expect(() => loadGoldJson(badType)).toThrow(/unknown type/)
    const badSignal = JSON.stringify({
      notes: { a: { entities: [], mentions: [{ entity: 'x', signal: 'telepathy' }], relations: [] } },
    })
    expect(() => loadGoldJson(badSignal)).toThrow(/unknown signal/)
  })

  it('rejects malformed gold files with a readable error', () => {
    expect(() => loadGoldJson('{not json')).toThrow(EvalGoldError)
    expect(() => loadGoldJson('{}')).toThrow(EvalGoldError)
  })
})

describe('compareCorpusToGold', () => {
  it('reports unlabeled notes and orphan gold entries', () => {
    const dir = mkdtempSync(join(tmpdir(), 'graph-eval-'))
    mkdirSync(join(dir, 'sub'), { recursive: true })
    writeFileSync(join(dir, 'a.md'), '# A\n')
    writeFileSync(join(dir, 'sub', 'b.md'), '---\ntype: note\n---\n# B\n')
    writeFileSync(join(dir, 'notes.txt'), 'ignored')
    const g: Gold = {
      notes: {
        a: { entities: [], mentions: [], relations: [] },
        missing: { entities: [], mentions: [], relations: [] },
      },
    }
    const parity = compareCorpusToGold(dir, g)
    expect(parity.unlabeled).toEqual(['b'])
    expect(parity.orphan).toEqual(['missing'])
    expect(parity.ok).toBe(false)
  })
})

describe('gateCheck', () => {
  it('fails below the precision floor', () => {
    const outcome = {
      metrics: {
        entities: { overall: { truePositives: 1, extracted: 2, gold: 1, precision: 0.5, recall: 1 }, byType: {} as never },
        relations: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        mentions: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        overall: { truePositives: 1, extracted: 2, gold: 1, precision: 0.5, recall: 1 },
      },
      parity: { unlabeled: [], orphan: [], ok: true },
      goldEntityCount: 50,
      goldRelationCount: 25,
    }
    const gate = gateCheck(outcome, { minGoldEntities: 50, minGoldRelations: 25 }, 0.9)
    expect(gate.passes).toBe(false)
    expect(gate.failures.some((f) => f.includes('precision 0.500'))).toBe(true)
  })

  it('fails when the gold comparison set is too small to be meaningful', () => {
    const outcome = {
      metrics: {
        entities: { overall: { truePositives: 1, extracted: 1, gold: 1, precision: 1, recall: 1 }, byType: {} as never },
        relations: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        mentions: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        overall: { truePositives: 1, extracted: 1, gold: 1, precision: 1, recall: 1 },
      },
      parity: { unlabeled: [], orphan: [], ok: true },
      goldEntityCount: 3,
      goldRelationCount: 2,
    }
    const gate = gateCheck(outcome, { minGoldEntities: 50, minGoldRelations: 25 }, 0.9)
    expect(gate.passes).toBe(false)
    expect(gate.failures.some((f) => f.includes('gold entities 3 < minimum 50'))).toBe(true)
    expect(gate.failures.some((f) => f.includes('gold relations 2 < minimum 25'))).toBe(true)
  })

  it('fails on corpus/gold parity drift even at perfect precision', () => {
    const outcome = {
      metrics: {
        entities: { overall: { truePositives: 1, extracted: 1, gold: 1, precision: 1, recall: 1 }, byType: {} as never },
        relations: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        mentions: { truePositives: 0, extracted: 0, gold: 0, precision: 1, recall: 1 },
        overall: { truePositives: 1, extracted: 1, gold: 1, precision: 1, recall: 1 },
      },
      parity: { unlabeled: ['new-note'], orphan: [], ok: false },
      goldEntityCount: 50,
      goldRelationCount: 25,
    }
    const gate = gateCheck(outcome, { minGoldEntities: 50, minGoldRelations: 25 }, 0.9)
    expect(gate.passes).toBe(false)
    expect(gate.failures[0]).toContain('parity failed')
  })
})
