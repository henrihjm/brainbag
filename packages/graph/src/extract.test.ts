import { describe, expect, it } from 'vitest'

import { extractNote, type NoteExtract } from './extract.js'

function claimOf(extract: NoteExtract, id: string) {
  const claim = extract.entities.find((candidate) => candidate.id === id)
  if (claim === undefined) throw new Error(`no entity claim for ${id}`)
  return claim
}

function mentionsOf(extract: NoteExtract, entity: string) {
  return extract.mentions.filter((mention) => mention.entity === entity)
}

describe('extractNote — wikilink signal', () => {
  it('claims each target as a phantom note with provenance and alias', () => {
    const extract = extractNote(
      [
        'Intro', // 1
        '', // 2
        'See [[Portable Knowledge Layer]] today.', // 3
        '', // 4
        'Also [[Basic Memory|the store]] again.', // 5
      ].join('\n'),
      'notebook',
    )
    expect(claimOf(extract, 'portable-knowledge-layer')).toEqual({
      id: 'portable-knowledge-layer',
      type: 'note',
      name: 'Portable Knowledge Layer',
      present: false, // unresolved target → phantom until its file exists
      confidence: 1,
    })
    expect(claimOf(extract, 'basic-memory')).toEqual({
      id: 'basic-memory',
      type: 'note',
      name: 'Basic Memory',
      aliases: ['the store'],
      present: false,
      confidence: 1,
    })
    expect(mentionsOf(extract, 'portable-knowledge-layer')).toEqual([
      { entity: 'portable-knowledge-layer', line: 3, signal: 'wikilink', confidence: 1 },
    ])
    expect(mentionsOf(extract, 'basic-memory')).toEqual([
      { entity: 'basic-memory', line: 5, signal: 'wikilink', confidence: 1 },
    ])
  })

  it('keeps line-number provenance exact across the note', () => {
    const extract = extractNote(
      ['one [[alpha]]', 'two', 'three', 'four', 'five [[beta]]'].join('\n'),
      'notebook',
    )
    expect(mentionsOf(extract, 'alpha').map((mention) => mention.line)).toEqual([1])
    expect(mentionsOf(extract, 'beta').map((mention) => mention.line)).toEqual([5])
  })

  it('dedupes identical claims and same-line mentions', () => {
    const extract = extractNote(
      '- [[Basic Memory]] and [[Basic Memory]] again\nand [[Basic Memory]] later\n',
      'notebook',
    )
    expect(extract.entities).toHaveLength(1)
    expect(mentionsOf(extract, 'basic-memory').map((mention) => mention.line)).toEqual([1, 2])
  })

  it('skips junk link targets instead of inventing empty entities', () => {
    const extract = extractNote('[[|alias]] [[ ]] [[]] [[ok]]', 'notebook')
    expect(extract.entities.map((claim) => claim.id)).toEqual(['ok'])
  })

  it('never claims a type from the link alone', () => {
    const extract = extractNote('[[Ada Lovelace]] wrote [[2026-09-24 kickoff]]', 'notebook')
    expect(claimOf(extract, 'ada-lovelace').type).toBe('note')
    expect(claimOf(extract, '2026-09-24-kickoff').type).toBe('note')
  })
})

describe('extractNote — relation signal', () => {
  it('records the relation with the verb as an open predicate', () => {
    const extract = extractNote(
      ['Title', '', '- relates_to [[Portable Knowledge Layer]]'].join('\n'),
      'notebook',
    )
    expect(extract.relations).toEqual([
      {
        subject: 'notebook', // the host note is the subject
        predicate: 'relates_to',
        object: 'portable-knowledge-layer',
        line: 3,
        confidence: 1,
      },
    ])
    expect(mentionsOf(extract, 'portable-knowledge-layer')).toEqual([
      { entity: 'portable-knowledge-layer', line: 3, signal: 'relation', confidence: 1 },
    ])
  })

  it('accepts undocumented verbs — the vocabulary stays open', () => {
    const extract = extractNote('- supports [[Basic Memory]]', 'notebook')
    expect(extract.relations[0]?.predicate).toBe('supports')
  })

  it('keeps the relation shape strict: capitalized or decorated lines are not relations', () => {
    const extract = extractNote(
      ['- Relates_to [[First Note]]', '- relates_to [[Second Note]] because reasons'].join('\n'),
      'notebook',
    )
    expect(extract.relations).toEqual([])
    // The targets are still mentioned — as plain wikilinks.
    expect(mentionsOf(extract, 'first-note').map((mention) => mention.signal)).toEqual(['wikilink'])
    expect(mentionsOf(extract, 'second-note').map((mention) => mention.signal)).toEqual(['wikilink'])
  })
})

describe('extractNote — observation signal', () => {
  it('types wikilink targets through a known category', () => {
    const extract = extractNote(
      ['# T', '', '- [decision] Chose [[basic-memory]] over alternatives'].join('\n'),
      'notebook',
    )
    expect(claimOf(extract, 'basic-memory')).toEqual({
      id: 'basic-memory',
      type: 'decision',
      name: 'basic-memory',
      present: false, // no file backing the observation — still a phantom
      confidence: 1,
    })
    expect(mentionsOf(extract, 'basic-memory')).toEqual([
      { entity: 'basic-memory', line: 3, signal: 'observation', confidence: 1 },
    ])
  })

  it('yields a mention with no type claim for unknown categories', () => {
    const extract = extractNote('- [mood] optimistic about [[Basic Memory]]', 'notebook')
    const claim = claimOf(extract, 'basic-memory')
    expect(claim.type).toBe('note')
    expect(claim.present).toBe(false)
    expect(mentionsOf(extract, 'basic-memory')).toEqual([
      { entity: 'basic-memory', line: 1, signal: 'observation', confidence: 1 },
    ])
  })

  it('never tokenizes bare prose — names without links or dates stay unextracted', () => {
    const extract = extractNote('- [person] Ada Lovelace reviewed the flow', 'notebook')
    expect(extract.entities).toEqual([])
    expect(extract.mentions).toEqual([])
  })

  it('backs dates at full confidence under the [date] category', () => {
    const extract = extractNote('- [date] Kickoff on 2026-09-24', 'notebook')
    expect(claimOf(extract, '2026-09-24')).toEqual({
      id: '2026-09-24',
      type: 'date',
      name: '2026-09-24',
      present: true,
      confidence: 1,
    })
    expect(mentionsOf(extract, '2026-09-24')).toEqual([
      { entity: '2026-09-24', line: 1, signal: 'observation', confidence: 1 },
    ])
  })

  it('extracts dates at pattern confidence outside the [date] category', () => {
    const extract = extractNote('- [decision] Done on 2026-09-24', 'notebook')
    expect(claimOf(extract, '2026-09-24')).toMatchObject({ type: 'date', confidence: 0.9 })
    expect(mentionsOf(extract, '2026-09-24')).toEqual([
      { entity: '2026-09-24', line: 1, signal: 'date-pattern', confidence: 0.9 },
    ])
  })

  it('rejects slug fragments and digit runs, keeping only clean dates', () => {
    const extract = extractNote(
      '- [decision] id-2026-09-24 and 2026-09-245 and 2026-09-24-standup vs 2026-09-24T10:00',
      'notebook',
    )
    expect(extract.entities.map((claim) => claim.id)).toEqual(['2026-09-24'])
    expect(mentionsOf(extract, '2026-09-24').map((mention) => mention.line)).toEqual([1])
  })

  it('skips implausible calendar dates', () => {
    const extract = extractNote('- [date] 2026-13-45 is not a day', 'notebook')
    expect(extract.entities).toEqual([])
    expect(extract.mentions).toEqual([])
  })

  it('does not double-extract a date inside a wikilink span', () => {
    const extract = extractNote('- [decision] [[2026-09-24 kickoff]] owns the date', 'notebook')
    expect(extract.entities.map((claim) => claim.id)).toEqual(['2026-09-24-kickoff'])
  })
})

describe('extractNote — frontmatter signal', () => {
  it('upgrades the note from type with field-line provenance, tags as aliases, dates anchored', () => {
    const extract = extractNote(
      [
        '---', // 1
        'title: Tool Note', // 2
        'type: tool', // 3
        'permalink: tool-note', // 4
        'tags: mcp, cli', // 5
        'created: 2026-09-20', // 6
        '---', // 7
        '', // 8
        'Body.', // 9
      ].join('\n'),
      'tool-note',
    )
    expect(claimOf(extract, 'tool-note')).toEqual({
      id: 'tool-note',
      type: 'tool',
      name: 'Tool Note',
      aliases: ['mcp', 'cli'],
      present: true,
      confidence: 1,
    })
    // The self-mention cites the type field's line, not the block start.
    expect(extract.mentions).toEqual([
      { entity: 'tool-note', line: 3, signal: 'frontmatter', confidence: 1 },
      { entity: '2026-09-20', line: 6, signal: 'date-pattern', confidence: 0.9 },
    ])
    expect(claimOf(extract, '2026-09-20')).toEqual({
      id: '2026-09-20',
      type: 'date',
      name: '2026-09-20',
      present: true,
      confidence: 0.9,
    })
  })

  it('reads tags in flow, block-list, and bare shapes', () => {
    const flow = extractNote(['---', 'tags: [a, b]', '---'].join('\n'), 'note')
    const block = extractNote(['---', 'tags:', '  - c', '  - d', '---'].join('\n'), 'note')
    const bare = extractNote(['---', 'tags: e', '---'].join('\n'), 'note')
    expect(claimOf(flow, 'note').aliases).toEqual(['a', 'b'])
    expect(claimOf(block, 'note').aliases).toEqual(['c', 'd'])
    expect(claimOf(bare, 'note').aliases).toEqual(['e'])
  })

  it('keeps notes untyped for unrecognized type values but still unions tags', () => {
    const extract = extractNote(
      ['---', 'title: Standard Note', 'type: standard', 'tags: reference', '---'].join('\n'),
      'standard-note',
    )
    expect(claimOf(extract, 'standard-note')).toEqual({
      id: 'standard-note',
      type: 'note',
      name: 'Standard Note',
      aliases: ['reference'],
      present: true,
      confidence: 1,
    })
    expect(extract.mentions).toEqual([])
  })

  it('parses nothing from an unterminated block and nothing without frontmatter', () => {
    const unterminated = extractNote(['---', 'title: Broken', 'type: tool'].join('\n'), 'broken')
    const plain = extractNote('# Just a heading\n\nBody text.\n', 'plain')
    expect(unterminated.entities).toEqual([])
    expect(unterminated.mentions).toEqual([])
    expect(plain.entities).toEqual([])
    expect(plain.mentions).toEqual([])
  })

  it('anchors modified dates too and ignores non-date field values', () => {
    const extract = extractNote(
      ['---', 'created: 2026-08-01', 'modified: 2026-09-02', '---', '', '- [note] created last September'].join('\n'),
      'notebook',
    )
    expect(claimOf(extract, '2026-08-01')).toMatchObject({ type: 'date', confidence: 0.9 })
    expect(claimOf(extract, '2026-09-02')).toMatchObject({ type: 'date', confidence: 0.9 })
    expect(extract.entities).toHaveLength(2)
  })
})

describe('extractNote — claims reconcile across signals', () => {
  it('merges same-line link claims and unions their display aliases', () => {
    const extract = extractNote(
      [
        '# T', // 1
        '', // 2
        'See [[Basic Memory]] and also [[Basic Memory|BM]].', // 3
        '', // 4
        '- [tool] [[Basic Memory]] works well', // 5
      ].join('\n'),
      'notebook',
    )
    const claims = extract.entities.filter((claim) => claim.id === 'basic-memory')
    // The two line-3 links collapse into one note claim (alias unioned);
    // the [tool] observation is a distinct convention-backed claim.
    expect(claims.map((claim) => claim.type)).toEqual(['note', 'tool'])
    expect(claims[0]).toMatchObject({ type: 'note', present: false, aliases: ['BM'] })
    // The tool claim is the convention-backed one the store's type upgrade keeps.
    expect(claims[1]).toMatchObject({ type: 'tool', present: false, confidence: 1 })
    // One wikilink mention for line 3 (two links collapse), one observation mention for line 5.
    expect(
      mentionsOf(extract, 'basic-memory').map((mention) => [mention.line, mention.signal]),
    ).toEqual([
      [3, 'wikilink'],
      [5, 'observation'],
    ])
  })

  it('extracts a full realistic note with every signal at once', () => {
    const extract = extractNote(
      [
        '---', // 1
        'title: Knowledge Graph Engine', // 2
        'type: project', // 3
        'permalink: knowledge-graph-engine', // 4
        'tags: graph, extraction', // 5
        'created: 2026-09-24', // 6
        '---', // 7
        '', // 8
        '# Knowledge Graph Engine', // 9
        '', // 10
        'A graph layer beside the [[Portable Knowledge Layer]] store.', // 11
        '', // 12
        '## Decisions', // 13
        '', // 14
        '- [decision] Chose SQLite over JSON files', // 15
        '- [date] Started on 2026-09-24', // 16
        '', // 17
        '## Relations', // 18
        '', // 19
        '- relates_to [[Portable Knowledge Layer]]', // 20
        '- supports [[Brainbag CLI]]', // 21
      ].join('\n'),
      'knowledge-graph-engine',
    )
    // Self: frontmatter-typed project with tag aliases.
    expect(claimOf(extract, 'knowledge-graph-engine')).toEqual({
      id: 'knowledge-graph-engine',
      type: 'project',
      name: 'Knowledge Graph Engine',
      aliases: ['graph', 'extraction'],
      present: true,
      confidence: 1,
    })
    expect(extract.mentions[0]).toEqual({
      entity: 'knowledge-graph-engine',
      line: 3,
      signal: 'frontmatter',
      confidence: 1,
    })
    // The decision observation names no tokens — no entities from line 15.
    expect(extract.entities.some((claim) => claim.name === 'SQLite')).toBe(false)
    // The linked layer: identical note claims collapse; mentions keep both signals.
    const layerClaims = extract.entities.filter((claim) => claim.id === 'portable-knowledge-layer')
    expect(layerClaims).toHaveLength(1)
    expect(claimOf(extract, 'portable-knowledge-layer')).toMatchObject({ type: 'note', present: false })
    expect(
      mentionsOf(extract, 'portable-knowledge-layer').map((mention) => [mention.line, mention.signal]),
    ).toEqual([
      [11, 'wikilink'],
      [20, 'relation'],
    ])
    // The date: anchored by frontmatter (0.9) and backed by the [date] observation (1.0).
    const dateClaims = extract.entities.filter((claim) => claim.id === '2026-09-24')
    expect(dateClaims.map((claim) => claim.confidence)).toEqual([0.9, 1])
    expect(
      mentionsOf(extract, '2026-09-24').map((mention) => [mention.line, mention.signal]),
    ).toEqual([
      [6, 'date-pattern'],
      [16, 'observation'],
    ])
    // Relations keep subject, verb, line, and confidence.
    expect(extract.relations).toEqual([
      {
        subject: 'knowledge-graph-engine',
        predicate: 'relates_to',
        object: 'portable-knowledge-layer',
        line: 20,
        confidence: 1,
      },
      {
        subject: 'knowledge-graph-engine',
        predicate: 'supports',
        object: 'brainbag-cli',
        line: 21,
        confidence: 1,
      },
    ])
    expect(claimOf(extract, 'brainbag-cli')).toMatchObject({ type: 'note', present: false })
  })
})
