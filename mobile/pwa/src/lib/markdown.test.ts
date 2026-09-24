import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown } from './markdown'

describe('parseMarkdown', () => {
  it('parses headings, paragraphs, lists, and code fences', () => {
    const blocks = parseMarkdown('# Title\n\nA paragraph line.\n\n- one\n- two\n\n```ts\nconst x = 1\n```')
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'paragraph', text: 'A paragraph line.' },
      { kind: 'list', items: ['one', 'two'] },
      { kind: 'code', text: 'const x = 1' },
    ])
  })

  it('joins wrapped paragraph lines with spaces', () => {
    expect(parseMarkdown('first line\nsecond line')).toEqual([
      { kind: 'paragraph', text: 'first line second line' },
    ])
  })

  it('does not treat #hashtag as a heading', () => {
    expect(parseMarkdown('#tag')[0]).toMatchObject({ kind: 'paragraph', text: '#tag' })
  })

  it('never emits empty list blocks on trailing blank lines', () => {
    const blocks = parseMarkdown('- a\n\n')
    expect(blocks).toEqual([{ kind: 'list', items: ['a'] }])
  })
})

describe('parseInline', () => {
  it('keeps wikilinks intact with their brackets', () => {
    expect(parseInline('Related: [[Attention as a budget]] for more.')).toEqual([
      { kind: 'text', text: 'Related: ' },
      { kind: 'wikilink', text: '[[Attention as a budget]]' },
      { kind: 'text', text: ' for more.' },
    ])
  })

  it('passes plain text through untouched', () => {
    expect(parseInline('no links here')).toEqual([{ kind: 'text', text: 'no links here' }])
  })

  it('handles a wikilink at the very end of the string', () => {
    expect(parseInline('see [[Other note]]')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'wikilink', text: '[[Other note]]' },
    ])
  })
})
