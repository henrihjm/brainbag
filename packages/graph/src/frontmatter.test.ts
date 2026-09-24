import { describe, expect, it } from 'vitest'
import { parseFrontmatter } from './frontmatter.js'

describe('parseFrontmatter', () => {
  it('returns simple top-level scalars from a frontmatter block', () => {
    const markdown = [
      '---',
      'title: Auth Flow Decisions',
      'permalink: auth-flow-decisions',
      'tags:',
      '  - auth',
      '---',
      '',
      '# Auth Flow Decisions',
      '',
    ].join('\n')
    expect(parseFrontmatter(markdown)).toEqual({
      title: 'Auth Flow Decisions',
      permalink: 'auth-flow-decisions',
    })
  })

  it('strips surrounding quotes (colons inside values survive)', () => {
    const markdown = [
      '---',
      'title: "Quoted: with colon"',
      "permalink: 'single-quoted'",
      '---',
      'body',
    ].join('\n')
    expect(parseFrontmatter(markdown)).toEqual({
      title: 'Quoted: with colon',
      permalink: 'single-quoted',
    })
  })

  it('returns an empty record when there is no frontmatter', () => {
    expect(parseFrontmatter('# Just a note\n')).toEqual({})
    expect(parseFrontmatter('\n---\nnot at line one\n---\n')).toEqual({})
  })

  it('treats an unterminated block as no frontmatter', () => {
    expect(parseFrontmatter('---\ntitle: Never Closed\n')).toEqual({})
  })

  it('skips empty values but keeps later scalar keys', () => {
    expect(parseFrontmatter('---\ntitle:\ntype: standard\n---\n')).toEqual({
      type: 'standard',
    })
  })
})
