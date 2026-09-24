import { describe, expect, it } from 'vitest'
import { MockVaultClient } from './MockVaultClient'
import { VaultError, type NoteContent } from './types'

function makeNote(overrides: Partial<NoteContent> = {}): NoteContent {
  return {
    path: 'research/existing-note.md',
    title: 'Existing note',
    markdown: 'A seeded note.',
    modified: '2026-09-24T10:00:00.000Z',
    ...overrides,
  }
}

describe('MockVaultClient', () => {
  it('reports the vault path and search availability', async () => {
    const client = new MockVaultClient([], '/Users/henri/basic-memory')
    await expect(client.vaultStatus()).resolves.toEqual({
      vaultPath: '/Users/henri/basic-memory',
      searchAvailable: true,
    })
  })

  it('writes a capture under the captures folder with a kebab-case file', async () => {
    const client = new MockVaultClient()
    const result = await client.capture({
      id: 'abc-123',
      title: 'Focus modes drain attention',
      text: 'Firing focus mode during deep work costs more than it saves.',
      folder: 'captures',
    })
    expect(result).toEqual({
      status: 'written',
      id: 'abc-123',
      file: 'captures/focus-modes-drain-attention.md',
    })
    const notes = await client.listNotes()
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({
      path: 'captures/focus-modes-drain-attention.md',
      title: 'Focus modes drain attention',
    })
  })

  it('rejects an empty capture instead of writing an empty file', async () => {
    const client = new MockVaultClient()
    const rejection = client.capture({ id: 'x', title: 'T', text: '   ', folder: 'captures' })
    await expect(rejection).rejects.toBeInstanceOf(VaultError)
    await expect(rejection).rejects.toMatchObject({ kind: 'invalid_input' })
  })

  it('rejects folder path escapes', async () => {
    const client = new MockVaultClient()
    await expect(
      client.capture({ id: 'x', title: 'T', text: 'body', folder: '../escape' }),
    ).rejects.toMatchObject({ kind: 'invalid_input' })
  })

  it('lists notes newest first regardless of insertion order', async () => {
    const client = new MockVaultClient([
      makeNote({ path: 'research/older.md', title: 'Older', modified: '2026-09-23T08:00:00.000Z' }),
      makeNote({ path: 'research/newer.md', title: 'Newer', modified: '2026-09-24T09:00:00.000Z' }),
    ])
    const notes = await client.listNotes()
    expect(notes.map((note) => note.title)).toEqual(['Newer', 'Older'])
  })

  it('returns note content by path and rejects unknown paths with io', async () => {
    const client = new MockVaultClient([makeNote()])
    await expect(client.readNote('research/existing-note.md')).resolves.toMatchObject({
      title: 'Existing note',
      markdown: 'A seeded note.',
    })
    await expect(client.readNote('research/missing.md')).rejects.toMatchObject({ kind: 'io' })
  })

  it('searches titles and bodies, and empty queries return no hits', async () => {
    const client = new MockVaultClient([makeNote({ markdown: 'Watcher indexes externally.' })])
    await expect(client.search('watcher')).resolves.toHaveLength(1)
    await expect(client.search('zzz-nothing')).resolves.toHaveLength(0)
    await expect(client.search('')).resolves.toHaveLength(0)
  })

  it('degrades honestly: search rejects when the child is down, browse still works', async () => {
    const client = new MockVaultClient([makeNote()])
    client.setSearchAvailable(false)
    await expect(client.search('existing')).rejects.toMatchObject({
      kind: 'unreachable',
      message: 'Search is unavailable.',
    })
    await expect(client.listNotes()).resolves.toHaveLength(1)
    await expect(client.vaultStatus()).resolves.toMatchObject({ searchAvailable: false })
  })

  it('suffixes file names on title collisions', async () => {
    const client = new MockVaultClient([makeNote()])
    const result = await client.capture({
      id: 'abc-124',
      title: 'Existing note',
      text: 'A second note with the same title.',
      folder: 'research',
    })
    expect(result.file).toBe('research/existing-note-2.md')
  })
})
