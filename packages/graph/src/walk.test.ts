import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { walkMarkdownFiles } from './walk.js'

describe('walkMarkdownFiles', () => {
  it('finds .md files in nested folders, sorted by relative path', () => {
    const store = mkdtempSync(join(tmpdir(), 'graph-walk-'))
    mkdirSync(join(store, 'projects', 'sub'), { recursive: true })
    writeFileSync(join(store, 'b-second.md'), 'x')
    writeFileSync(join(store, 'a-first.md'), 'x')
    writeFileSync(join(store, 'projects', 'nested-note.md'), 'x')
    writeFileSync(join(store, 'projects', 'sub', 'deep.md'), 'x')
    writeFileSync(join(store, 'not-a-note.txt'), 'x')
    expect(walkMarkdownFiles(store).map((f) => f.relPath)).toEqual([
      'a-first.md',
      'b-second.md',
      'projects/nested-note.md',
      'projects/sub/deep.md',
    ])
  })

  it('skips hidden directories like .graph and .obsidian', () => {
    const store = mkdtempSync(join(tmpdir(), 'graph-walk-'))
    mkdirSync(join(store, '.graph'), { recursive: true })
    mkdirSync(join(store, '.obsidian'), { recursive: true })
    writeFileSync(join(store, '.graph', 'index.sqlite'), 'x')
    writeFileSync(join(store, '.obsidian', 'config.md'), 'x')
    writeFileSync(join(store, 'note.md'), 'x')
    expect(walkMarkdownFiles(store).map((f) => f.relPath)).toEqual(['note.md'])
  })

  it('accepts uppercase .MD extensions', () => {
    const store = mkdtempSync(join(tmpdir(), 'graph-walk-'))
    writeFileSync(join(store, 'UPPER.MD'), 'x')
    expect(walkMarkdownFiles(store).map((f) => f.relPath)).toEqual(['UPPER.MD'])
  })
})
