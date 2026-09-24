import { describe, expect, it } from 'vitest'
import { slugify, titleCase } from './slug.js'

describe('slugify', () => {
  it('kebab-cases titles and bare names', () => {
    expect(slugify('Portable Knowledge Layer')).toBe('portable-knowledge-layer')
    expect(slugify('  auth  flow! ')).toBe('auth-flow')
  })

  it('is idempotent on existing kebab-case permalinks', () => {
    expect(slugify('knowledge-graph-engine')).toBe('knowledge-graph-engine')
  })

  it('collapses underscores, punctuation, and separator runs', () => {
    expect(slugify('my_note--v2!!')).toBe('my-note-v2')
  })

  it('strips diacritics so accents do not fork identity', () => {
    expect(slugify('Héllo Wörld')).toBe('hello-world')
  })

  it('reduces separator-only names to the empty string', () => {
    expect(slugify(' -- ')).toBe('')
  })
})

describe('titleCase', () => {
  it('humanizes kebab-case file stems', () => {
    expect(titleCase('knowledge-graph-engine')).toBe('Knowledge Graph Engine')
    expect(titleCase('my_note')).toBe('My Note')
  })

  it('passes single words through untouched', () => {
    expect(titleCase('Henri')).toBe('Henri')
  })
})
