import { describe, expect, it } from 'vitest'
import { MockVaultClient } from './MockVaultClient'
import { VaultError, type Note } from './types'

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    path: 'meetings/standup.md',
    title: 'Standup',
    tags: ['work'],
    body: '# Standup',
    updatedAt: 1758700000,
    ...overrides,
  }
}

describe('MockVaultClient', () => {
  it('reports no vault before one is picked and a vault after', async () => {
    const client = new MockVaultClient([makeNote()], null)

    await expect(client.vaultStatus()).resolves.toMatchObject({
      vaultPath: null,
      exists: false,
    })

    await client.pickVault('/vault')
    await expect(client.vaultStatus()).resolves.toMatchObject({
      vaultPath: '/vault',
      exists: true,
      noteCount: 1,
    })
  })

  it('rejects empty and relative vault paths with an invalid_input error', async () => {
    const client = new MockVaultClient([])
    await expect(client.pickVault('')).rejects.toMatchObject({ kind: 'invalid_input' })
    await expect(client.pickVault('relative/path')).rejects.toMatchObject({
      kind: 'invalid_input',
      message: 'Not a folder: relative/path',
    })
  })

  it('lists notes newest first', async () => {
    const client = new MockVaultClient([
      makeNote({ path: 'a.md', updatedAt: 1 }),
      makeNote({ path: 'b.md', updatedAt: 2 }),
    ])
    const notes = await client.listNotes()
    expect(notes.map((n) => n.path)).toEqual(['b.md', 'a.md'])
  })

  it('readNote rejects with an io error for missing paths', async () => {
    const client = new MockVaultClient([makeNote()])
    await expect(client.readNote('missing.md')).rejects.toMatchObject({
      kind: 'io',
      message: 'Note not found: missing.md',
    })
  })

  it('writeNote updates an existing note in place and appends new ones', async () => {
    const client = new MockVaultClient([makeNote()])

    const updated = await client.writeNote('meetings/standup.md', {
      tags: ['work', 'followup'],
      body: '# Standup\n\nUpdated.',
    })
    expect(updated.title).toBe('Standup')
    // Like the real core (a fresh file mtime after write), not the seeded one.
    expect(updated.updatedAt).toBeGreaterThan(1758700000)
    expect((await client.listNotes()).length).toBe(1)

    const created = await client.writeNote('ideas/new.md', { tags: [], body: 'Fresh' })
    // No frontmatter, no H1 — title falls back to the file name (the core's chain).
    expect(created.title).toBe('new')
    expect((await client.listNotes()).length).toBe(2)
  })

  it('writeNote re-derives the title from a changed H1', async () => {
    const client = new MockVaultClient([makeNote()])
    const updated = await client.writeNote('meetings/standup.md', {
      tags: ['work'],
      body: '# Daily check-in\n\nRenamed.',
    })
    expect(updated.title).toBe('Daily check-in')
  })

  it('deleteNote removes the note (unknown paths resolve silently — mock simplification)', async () => {
    const client = new MockVaultClient([makeNote()])
    await client.deleteNote('meetings/standup.md')
    await client.deleteNote('missing.md')
    expect(await client.listNotes()).toEqual([])
  })

  it('search matches title, body, or tags case-insensitively', async () => {
    const client = new MockVaultClient([
      makeNote(),
      makeNote({ path: 'b.md', title: 'Roadmap', body: 'nothing', tags: ['plan'] }),
    ])
    expect((await client.search('standup')).map((n) => n.path)).toEqual([
      'meetings/standup.md',
    ])
    expect((await client.search('PLAN')).map((n) => n.path)).toEqual(['b.md'])
    expect(await client.search('zzz')).toEqual([])
  })

  it('delivers vault-change events to subscribers until they unsubscribe', async () => {
    const client = new MockVaultClient([makeNote()])
    const handler = vi.fn()
    const unsubscribe = await client.onVaultChanged(handler)

    client.emit({ kind: 'modified', path: 'meetings/standup.md', at: 1 })
    expect(handler).toHaveBeenCalledTimes(1)

    unsubscribe()
    client.emit({ kind: 'created', path: 'x.md', at: 2 })
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('VaultError is an Error with kind and message', () => {
    const error = new VaultError('io', 'disk full')
    expect(error).toBeInstanceOf(Error)
    expect(error.kind).toBe('io')
    expect(error.message).toBe('disk full')
  })
})
