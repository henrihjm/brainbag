import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import type { GraphMention, GraphRelation } from './model.js'
import type { EntityInput } from './store.js'
import { SqliteGraphStore } from './store.js'

/**
 * A small synthetic store exercising the seams the store supports today:
 * frontmatter identity (title/permalink), plain notes, nested folders, and a
 * non-markdown file that must be ignored.
 */
function makeStore(): string {
  const store = mkdtempSync(join(tmpdir(), 'graph-store-'))
  mkdirSync(join(store, 'projects'), { recursive: true })
  writeFileSync(
    join(store, 'Knowledge Graph Engine.md'),
    [
      '---',
      'title: Knowledge Graph Engine',
      'permalink: knowledge-graph-engine',
      '---',
      '',
      '# Knowledge Graph Engine',
      '',
      'A graph layer beside the store.',
    ].join('\n'),
  )
  writeFileSync(
    join(store, 'projects', 'Auto Linker.md'),
    'The auto-linker epic. Plain note without frontmatter.',
  )
  writeFileSync(join(store, 'not-a-note.txt'), 'ignored')
  writeFileSync(join(store, 'README.md'), '# store readme\n')
  return store
}

function openStore(dbPath = ':memory:'): SqliteGraphStore {
  return new SqliteGraphStore({ dbPath })
}

function mention(entity: string, note: string, line: number): GraphMention {
  return { entity, note, line, signal: 'wikilink', confidence: 1 }
}

function relation(
  subject: string,
  predicate: string,
  object: string,
  note: string,
  line = 1,
): GraphRelation {
  return { subject, predicate, object, note, line, confidence: 1 }
}

async function graphFixture(store: SqliteGraphStore): Promise<void> {
  // a-project -[relates_to]-> host-note -[mentions]-> {a-person, a-tool}
  store.upsertEntity({ id: 'host-note', type: 'note', name: 'Host Note', confidence: 1 })
  store.upsertEntity({
    id: 'a-person',
    type: 'person',
    name: 'Ada Operator',
    aliases: ['Ada'],
    confidence: 1,
  })
  store.upsertEntity({ id: 'a-tool', type: 'tool', name: 'basic-memory', confidence: 1 })
  store.upsertEntity({
    id: 'a-project',
    type: 'project',
    name: 'Graph Engine',
    confidence: 1,
  })
  store.recordMention(mention('a-person', 'host-note', 4))
  store.recordMention(mention('a-tool', 'host-note', 7))
  store.recordRelation(relation('a-project', 'relates_to', 'host-note', 'host-note', 12))
}

const tempDirs: string[] = []
function tempDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'graph-db-'))
  tempDirs.push(dir)
  return join(dir, 'index.sqlite')
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

describe('SqliteGraphStore.build', () => {
  it('creates the spec DDL and reports the rebuild', async () => {
    const store = openStore()
    const report = await store.build(makeStore())
    expect(report.notes).toBe(3) // 2 notes + README.md; .txt ignored
    expect(report.entities).toBe(3)
    expect(report.dbPath).toBe(':memory:')
    expect(report.builtAt).toBeTruthy()
    store.close()
  })

  it('roundtrips rows through the sqlite file across reopen', async () => {
    const dir = makeStore()
    const dbPath = tempDb()
    const first = new SqliteGraphStore({ dbPath })
    await first.build(dir)
    first.close()

    const second = new SqliteGraphStore({ dbPath })
    const entity = await second.get('knowledge-graph-engine')
    expect(entity).toMatchObject({
      id: 'knowledge-graph-engine',
      type: 'note',
      name: 'Knowledge Graph Engine', // frontmatter title beats the file stem
      present: true,
    })
    const autoLinker = await second.get('auto-linker')
    expect(autoLinker).toMatchObject({ type: 'note', name: 'Auto Linker' })
    second.close()
  })

  it('is a full deterministic rebuild — re-building replaces all rows', async () => {
    const store = openStore()
    const dir = makeStore()
    await store.build(dir)

    // Simulate stale derived data from an older extraction pass.
    store.upsertEntity({ id: 'ghost', type: 'tool', name: 'Ghost', confidence: 1 })
    store.recordMention(mention('ghost', 'ghost-note', 1))
    await store.build(dir)
    expect(await store.get('ghost')).toBeNull()
    store.close()
  })

  it('never modifies the store and writes only inside the db path', async () => {
    const dir = makeStore()
    const dbPath = tempDb()

    const hash = (path: string): string =>
      createHash('sha256').update(readFileSync(path)).digest('hex')
    const snapshot = new Map<string, string>()
    const walk = (root: string, into: Map<string, string>, prefix = ''): void => {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
        if (entry.isDirectory()) {
          walk(join(root, entry.name), into, rel)
        } else {
          into.set(rel, hash(join(root, entry.name)))
        }
      }
    }
    walk(dir, snapshot)
    expect(snapshot.size).toBe(4)

    const store = new SqliteGraphStore({ dbPath })
    await store.build(dir)
    store.close()

    const after = new Map<string, string>()
    walk(dir, after)
    expect([...after.keys()].sort()).toEqual([...snapshot.keys()].sort())
    for (const [rel, digest] of after) {
      expect(snapshot.get(rel)).toBe(digest) // byte-identical: store untouched
    }
  })

  it('creates the db inside nested paths and throws on a missing store', async () => {
    const dbPath = tempDb()
    const nested = dbPath.replace(/[^/]+$/, 'deep/dir/index.sqlite')
    const store = new SqliteGraphStore({ dbPath: nested })
    await expect(store.build('/nonexistent/store-path')).rejects.toThrow(
      /store directory does not exist/,
    )
    store.close()
  })
})

describe('SqliteGraphStore.related', () => {
  it('traverses relations and mentions breadth-first, depth 1 by default', async () => {
    const store = openStore()
    await graphFixture(store)
    const depth1 = await store.related('a-project')
    expect(depth1.depth).toBe(1)
    expect(depth1.entity?.id).toBe('a-project')
    expect(depth1.related).toEqual([
      {
        via: 'relates_to',
        entity: expect.objectContaining({ id: 'host-note' }),
        confidence: 1,
        provenance: ['host-note.md:12'],
      },
    ])

    const depth2 = await store.related('a-project', { depth: 2 })
    expect(depth2.related.map((r) => r.entity.id)).toEqual([
      'host-note',
      'a-person',
      'a-tool',
    ])
    expect(depth2.related.map((r) => r.via)).toEqual(['relates_to', 'mentions', 'mentions'])
    store.close()
  })

  it('collapses nodes reached by several routes and merges provenance', async () => {
    const store = openStore()
    await graphFixture(store)
    store.upsertEntity({ id: 'hub-note', type: 'note', name: 'Hub Note', confidence: 1 })
    store.recordMention(mention('a-tool', 'hub-note', 3))
    store.recordRelation(relation('hub-note', 'relates_to', 'a-person', 'hub-note', 9))

    // Depth 4: hub-note itself is discovered at hop 3, so its outgoing edge
    // to a-person is examined on hop 4 — the second route's provenance must
    // merge into a-person's entry.
    const result = await store.related('a-project', { depth: 4 })
    const person = result.related.find((r) => r.entity.id === 'a-person')
    expect(person?.provenance).toEqual(['host-note.md:4', 'hub-note.md:9'])
    store.close()
  })

  it('filters by entity type across hops', async () => {
    const store = openStore()
    await graphFixture(store)
    const result = await store.related('a-project', {
      depth: 2,
      types: ['person', 'tool'],
    })
    expect(result.related.map((r) => r.entity.id)).toEqual(['a-person', 'a-tool'])
    store.close()
  })

  it('clamps depth to the 1..4 window', async () => {
    const store = openStore()
    await graphFixture(store)
    expect((await store.related('a-project', { depth: 0 })).depth).toBe(1)
    expect((await store.related('a-project', { depth: 99 })).depth).toBe(4)
    expect((await store.related('a-project', { depth: 2.7 })).depth).toBe(2)
    store.close()
  })

  it('resolves titles and aliases case-insensitively', async () => {
    const store = openStore()
    await graphFixture(store)
    expect((await store.related('Ada Operator')).entity?.id).toBe('a-person')
    expect((await store.related('ada')).entity?.id).toBe('a-person')
    expect((await store.get('ADA'))?.id).toBe('a-person')
    store.close()
  })

  it('returns a structured empty result for unknown names instead of throwing', async () => {
    const store = openStore()
    await graphFixture(store)
    const result = await store.related('no-such-entity')
    expect(result.entity).toBeNull()
    expect(result.related).toEqual([])
    expect(result.store.builtAt).toBeNull()
    store.close()
  })

  it('respects the limit and reports store info', async () => {
    const store = openStore()
    await graphFixture(store)
    const result = await store.related('a-project', { depth: 2, limit: 1 })
    expect(result.related).toHaveLength(1)
    expect(result.store.noteCount).toBe(1)
    expect(result.store.entityCount).toBe(4)
    store.close()
  })
})

describe('SqliteGraphStore seam validations', () => {
  it('rejects out-of-range confidence, unknown signals, and bogus lines', async () => {
    const store = openStore()
    store.upsertEntity({ id: 'n', type: 'note', name: 'N', confidence: 1 })

    expect(() =>
      store.upsertEntity({ id: 'x', type: 'person', name: 'X', confidence: 1.5 }),
    ).toThrow(/confidence/)
    // The store must reject what the types forbid — injected past the
    // typechecker to exercise the runtime guard.
    const bogusType = { id: 'x', type: 'widget', name: 'X', confidence: 1 } as unknown as EntityInput
    expect(() => store.upsertEntity(bogusType)).toThrow(/entity type/)
    expect(() => store.recordMention(mention('n', '', 1))).toThrow(/non-empty/)
    expect(() => store.recordMention(mention('n', 'n', 0))).toThrow(/1-based/)
    const bogusSignal = { ...mention('n', 'n', 1), signal: 'vibes' } as unknown as GraphMention
    expect(() => store.recordMention(bogusSignal)).toThrow(/signal/)
    expect(() => store.recordRelation(relation('n', 'relates_to', 'missing', 'n'))).toThrow(
      /FOREIGN KEY/,
    )
    store.close()
  })

  it('merges repeated entity writes: type upgrade, alias union, present OR, max confidence', async () => {
    const store = openStore()
    store.upsertEntity({
      id: 'ada',
      type: 'note',
      name: 'ada',
      confidence: 0.4,
      present: false,
    })
    store.upsertEntity({
      id: 'ada',
      type: 'person',
      name: 'Ada Operator',
      aliases: ['Ada', 'ada'],
      confidence: 0.9,
    })
    const entity = await store.get('ada')
    expect(entity).toEqual({
      id: 'ada',
      type: 'person', // specific type upgraded the note placeholder
      name: 'Ada Operator',
      aliases: ['Ada'], // deduped case-insensitively, first spelling kept
      present: true, // phantom flag cleared
      confidence: 0.9, // max of both writes
    })
    store.close()
  })

  it('export returns the {nodes, edges} shape', async () => {
    const store = openStore()
    await graphFixture(store)
    const { nodes, edges } = await store.export()
    expect(nodes.map((n) => n.id).sort()).toEqual([
      'a-person',
      'a-project',
      'a-tool',
      'host-note',
    ])
    expect(edges).toEqual([
      {
        subject: 'a-project',
        predicate: 'relates_to',
        object: 'host-note',
        note: 'host-note',
        line: 12,
        confidence: 1,
      },
    ])
    store.close()
  })
})

describe('SqliteGraphStore.build with the deterministic extractors', () => {
  it('derives typed entities, mentions, and relations from note content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'graph-extract-'))
    tempDirs.push(dir)
    writeFileSync(
      join(dir, 'Graph Engine.md'),
      [
        '---', // 1
        'title: Graph Engine', // 2
        'type: project', // 3
        'permalink: graph-engine', // 4
        'created: 2026-09-24', // 5
        '---', // 6
        '', // 7
        '- [tool] Chose [[basic-memory]] over alternatives', // 8
        '- relates_to [[Portable Knowledge Layer]]', // 9
      ].join('\n'),
    )
    const store = openStore()
    await store.build(dir)

    // The note's own file upgrades it from frontmatter; the observed tool
    // and the relation target stay phantoms until their files exist.
    expect(await store.get('graph-engine')).toMatchObject({
      type: 'project',
      name: 'Graph Engine',
      present: true,
    })
    expect(await store.get('basic-memory')).toMatchObject({
      type: 'tool',
      present: false, // observed, but no note file exists yet
    })
    expect(await store.get('portable-knowledge-layer')).toMatchObject({
      type: 'note',
      present: false,
    })
    expect(await store.get('2026-09-24')).toMatchObject({
      type: 'date',
      present: true,
      confidence: 0.9,
    })

    const { nodes, edges } = await store.export()
    expect(nodes.map((node) => node.id).sort()).toEqual([
      '2026-09-24',
      'basic-memory',
      'graph-engine',
      'portable-knowledge-layer',
    ])
    // The relation flows through build with subject, predicate, provenance.
    expect(edges).toEqual([
      {
        subject: 'graph-engine',
        predicate: 'relates_to',
        object: 'portable-knowledge-layer',
        note: 'graph-engine',
        line: 9,
        confidence: 1,
      },
    ])
    store.close()
  })
})

