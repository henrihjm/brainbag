import { readFileSync } from 'node:fs'
// Named import: under NodeNext the default export of ajv's CJS bundle types as
// the module namespace (not constructable), while the named class export
// typechecks and constructs on both ESM and CJS interop paths.
import { Ajv } from 'ajv'
import { describe, expect, it } from 'vitest'
import type { GraphEntity, GraphMention, GraphRelation } from './model.js'

// The published schema is the cross-language contract (dashboard export, MCP
// consumers); these tests pin it to the TypeScript model's shape in both
// directions — valid model objects must validate, malformed ones must not.

const schema = JSON.parse(
  readFileSync(new URL('../schema/graph.schema.json', import.meta.url), 'utf8'),
) as object

function validator(definition: string): (data: unknown) => boolean {
  const ajv = new Ajv({ allErrors: true })
  return ajv.compile({ $ref: `#/definitions/${definition}`, ...schema })
}

const entity: GraphEntity = {
  id: 'knowledge-graph-engine',
  type: 'project',
  name: 'Knowledge Graph Engine',
  aliases: ['KGE'],
  confidence: 1,
  present: true,
}

const mention: GraphMention = {
  entity: 'henri',
  note: 'knowledge-graph-engine',
  line: 4,
  signal: 'wikilink',
  confidence: 1,
}

const relation: GraphRelation = {
  subject: 'knowledge-graph-engine',
  predicate: 'relates_to',
  object: 'portable-knowledge-layer',
  note: 'knowledge-graph-engine',
  line: 12,
  confidence: 1,
}

describe('published JSON schema (schema/graph.schema.json)', () => {
  it('accepts a GraphEntity-shaped object', () => {
    expect(validator('entity')(entity)).toBe(true)
  })

  it('accepts a phantom entity (present: false) — unresolved wikilink target', () => {
    expect(validator('entity')({ ...entity, present: false })).toBe(true)
  })

  it('rejects a confidence outside 0..1, an unknown type, and missing fields', () => {
    expect(validator('entity')({ ...entity, confidence: 1.5 })).toBe(false)
    expect(validator('entity')({ ...entity, confidence: -0.1 })).toBe(false)
    expect(validator('entity')({ ...entity, type: 'organization' })).toBe(false)
    const { present: _present, ...missingPresent } = entity
    expect(validator('entity')(missingPresent)).toBe(false)
  })

  it('accepts a mention row and rejects an unknown signal', () => {
    expect(validator('mention')(mention)).toBe(true)
    expect(validator('mention')({ ...mention, signal: 'vibes' })).toBe(false)
    expect(validator('mention')({ ...mention, line: 0 })).toBe(false)
  })

  it('accepts a relation row and rejects a missing line number', () => {
    expect(validator('relation')(relation)).toBe(true)
    const { line: _line, ...missingLine } = relation
    expect(validator('relation')(missingLine)).toBe(false)
  })

  it('accepts the {nodes, edges} export envelope', () => {
    const graphExport = {
      nodes: [entity, { ...entity, id: 'portable-knowledge-layer', type: 'note', present: false }],
      edges: [relation],
    }
    expect(validator('export')(graphExport)).toBe(true)
    expect(validator('export')({ nodes: [], edges: [] })).toBe(true)
    expect(validator('export')({ nodes: [] })).toBe(false)
  })

  it('accepts a neighborhood with a structured empty result (entity null)', () => {
    const store = { path: '/tmp/index.sqlite', builtAt: null, noteCount: 0, entityCount: 0 }
    expect(validator('neighborhood')({ entity: null, depth: 1, related: [], store })).toBe(true)
    expect(
      validator('neighborhood')({
        entity,
        depth: 1,
        related: [{ via: 'mentions', entity, confidence: 1, provenance: ['note.md:4'] }],
        store: { ...store, builtAt: '2026-09-24T20:58:00Z', noteCount: 214, entityCount: 1180 },
      }),
    ).toBe(true)
  })

  it('rejects a traversal depth outside the 1..4 contract', () => {
    const store = { path: '/tmp/index.sqlite', builtAt: null, noteCount: 0, entityCount: 0 }
    expect(validator('neighborhood')({ entity: null, depth: 0, related: [], store })).toBe(false)
    expect(validator('neighborhood')({ entity: null, depth: 5, related: [], store })).toBe(false)
  })
})
