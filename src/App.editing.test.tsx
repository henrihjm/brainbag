import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { MockVaultClient } from './vault/MockVaultClient'
import type { Note, NoteDoc } from './vault/types'

// The CM6 wrapper is exercised in its own test file; the flows under test here
// (dirty tracking, save, create, delete wiring) run against a textarea with
// the same value/onChange contract.
vi.mock('./components/MarkdownEditor', () => ({
  MarkdownEditor: function EditorStub({
    value,
    onChange,
  }: {
    value: string
    onChange: (next: string) => void
  }) {
    return (
      <textarea
        aria-label="Note source"
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    )
  },
}))

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    path: 'meetings/standup.md',
    title: 'Standup',
    tags: ['work'],
    body: '# Standup\n\nNotes from today.',
    updatedAt: 1758700000,
    ...overrides,
  }
}

/** MockVaultClient that records writes and deletes without changing behavior. */
class SpyVaultClient extends MockVaultClient {
  writes: Array<{ path: string; doc: NoteDoc }> = []
  deletedPaths: string[] = []

  writeNote(path: string, doc: NoteDoc): Promise<Note> {
    this.writes.push({ path, doc })
    return super.writeNote(path, doc)
  }

  deleteNote(path: string): Promise<void> {
    this.deletedPaths.push(path)
    return super.deleteNote(path)
  }
}

describe('App — editing (clean/dirty/save)', () => {
  it('keeps Save disabled for a clean note', async () => {
    const user = userEvent.setup()
    render(<App client={new SpyVaultClient([makeNote()])} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    await screen.findByRole('textbox', { name: 'Note source' })

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByTitle('This note has unsaved changes')).toBeNull()
  })

  it('marks the note dirty on edit and persists the draft through the client on Save', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.clear(editor)
    await user.type(editor, '# Standup\n\nEdited body.')

    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(screen.getByTitle('This note has unsaved changes')).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(client.writes).toHaveLength(1))
    expect(client.writes[0]).toEqual({
      path: 'meetings/standup.md',
      doc: { tags: ['work'], body: '# Standup\n\nEdited body.' },
    })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled())
    expect(screen.queryByTitle('This note has unsaved changes')).toBeNull()
  })

  it('names a failed save instead of losing it silently', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    vi.spyOn(client, 'writeNote').mockRejectedValue(
      new Error('vault folder went away'),
    )
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.clear(editor)
    await user.type(editor, 'changed')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('vault folder went away')
    // The draft survives the failure — Save stays available.
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})

describe('App — creating notes', () => {
  it('writes a new note with the derived path and H1 body, then selects it', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.click(screen.getByRole('button', { name: 'New note' }))
    await user.type(screen.getByRole('textbox', { name: 'Note title' }), 'Research: vault')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(client.writes).toHaveLength(1))
    expect(client.writes[0]).toEqual({
      path: 'Research vault.md',
      doc: { tags: [], body: '# Research: vault\n' },
    })
    expect(await screen.findByRole('heading', { level: 2, name: 'Research: vault' })).toBeVisible()
    expect(
      within(screen.getByRole('navigation', { name: 'Notes sidebar' })).getByRole('button', {
        name: /Research: vault/,
      }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('refuses a duplicate filename without writing', async () => {
    const user = userEvent.setup()
    // notePathFromTitle('Standup') derives 'Standup.md', so seed the collision
    // at exactly that path.
    const client = new SpyVaultClient([makeNote({ path: 'Standup.md' })])
    render(<App client={client} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.click(screen.getByRole('button', { name: 'New note' }))
    await user.type(screen.getByRole('textbox', { name: 'Note title' }), 'Standup')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A note named Standup.md already exists.',
    )
    expect(client.writes).toHaveLength(0)
  })

  it('requires a title', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.click(screen.getByRole('button', { name: 'New note' }))
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Give the note a title first.')
    expect(client.writes).toHaveLength(0)
  })

  it('surfaces a failed create inline in the form', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    vi.spyOn(client, 'writeNote').mockRejectedValue(new Error('disk full'))
    render(<App client={client} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.click(screen.getByRole('button', { name: 'New note' }))
    await user.type(screen.getByRole('textbox', { name: 'Note title' }), 'New thing')
    await user.click(screen.getByRole('button', { name: 'Create' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('disk full')
    // The form stays open with the typed title preserved.
    expect(screen.getByRole('textbox', { name: 'Note title' })).toHaveValue('New thing')
  })
})
