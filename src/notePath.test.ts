import { describe, expect, it } from 'vitest'
import { isPathTaken, notePathFromTitle } from './notePath'

describe('notePathFromTitle', () => {
  it('keeps spaces and case, and appends .md', () => {
    expect(notePathFromTitle('Research: vault design')).toBe('Research vault design.md')
    expect(notePathFromTitle('2026-09-24 standup')).toBe('2026-09-24 standup.md')
  })

  it('flattens path separators and filesystem-unsafe characters', () => {
    expect(notePathFromTitle('meetings/standup')).toBe('meetings-standup.md')
    expect(notePathFromTitle('a:b|c*d')).toBe('a b c d.md')
  })

  it('passes through an explicit .md title without doubling it', () => {
    expect(notePathFromTitle('Standup.md')).toBe('Standup.md')
    expect(notePathFromTitle('standup.MD')).toBe('standup.md')
  })

  it('collapses whitespace and dash runs', () => {
    expect(notePathFromTitle('  many   spaces  ')).toBe('many spaces.md')
    expect(notePathFromTitle('dash--run')).toBe('dash-run.md')
  })

  it('rejects titles that strip to nothing', () => {
    expect(notePathFromTitle('')).toBeNull()
    expect(notePathFromTitle('   ')).toBeNull()
    expect(notePathFromTitle('///')).toBeNull()
    expect(notePathFromTitle('.md')).toBeNull()
    expect(notePathFromTitle('-')).toBeNull()
  })
})

describe('isPathTaken', () => {
  const notes = [{ path: 'a.md' }, { path: 'b/c.md' }]

  it('matches exact paths only', () => {
    expect(isPathTaken('a.md', notes)).toBe(true)
    expect(isPathTaken('A.md', notes)).toBe(false)
    expect(isPathTaken('d.md', notes)).toBe(false)
  })
})
