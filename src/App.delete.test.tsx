import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { MockVaultClient } from './vault/MockVaultClient'
import type { Note } from './vault/types'

/** Sidebar-scoped queries: the editor's Delete button also matches /title/. */
async function sidebar() {
  return within(await screen.findByRole('navigation', { name: 'Notes sidebar' }))
}

// The CM6 wrapper is exercised in its own test file; the delete flows run
// against a textarea with the same value/onChange contract.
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

/** MockVaultClient that records deletes without changing behavior. */
class SpyVaultClient extends MockVaultClient {
  deletes: string[] = []

  deleteNote(path: string): Promise<void> {
    this.deletes.push(path)
    return super.deleteNote(path)
  }
}

describe('App — delete flow', () => {
  it('Cancel leaves the note in place', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await (await sidebar()).findByRole('button', { name: /Standup/ }))
    await user.click(screen.getByRole('button', { name: 'Delete Standup' }))

    const dialog = screen.getByRole('dialog', { name: 'Delete “Standup”?' })
    expect(dialog).toHaveTextContent('meetings/standup.md')
    expect(dialog).toHaveTextContent('deleted permanently')

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect((await sidebar()).getByRole('button', { name: /Standup/ })).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Note source' })).toBeVisible()
    expect(client.deletes).toHaveLength(0)
  })

  it('Confirm deletes through the core, clears the editor, and refreshes the list', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await (await sidebar()).findByRole('button', { name: /Standup/ }))
    await user.click(screen.getByRole('button', { name: 'Delete Standup' }))
    await user.click(screen.getByRole('button', { name: 'Delete note' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(client.deletes).toEqual(['meetings/standup.md'])
    // The deleted note is gone from the sidebar and the editor shows the
    // empty state rather than a file that no longer exists.
    expect((await sidebar()).queryByRole('button', { name: /Standup/ })).toBeNull()
    expect(screen.getByText('Select a note to read and edit it here.')).toBeVisible()
  })

  it('keeps the dialog open with the error when the core refuses the delete', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    vi.spyOn(client, 'deleteNote').mockRejectedValueOnce(new Error('disk refused'))
    render(<App client={client} />)

    await user.click(await (await sidebar()).findByRole('button', { name: /Standup/ }))
    await user.click(screen.getByRole('button', { name: 'Delete Standup' }))
    await user.click(screen.getByRole('button', { name: 'Delete note' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('disk refused')
    // Still armed: the dialog stayed open and the note is untouched.
    expect(screen.getByRole('dialog', { name: 'Delete “Standup”?' })).toBeVisible()
    expect((await sidebar()).getByRole('button', { name: /Standup/ })).toBeVisible()
  })

  it('a dirty draft does not leak into the editor after its note is deleted', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await (await sidebar()).findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' unsaved thoughts')
    await user.click(screen.getByRole('button', { name: 'Delete Standup' }))
    await user.click(screen.getByRole('button', { name: 'Delete note' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByText('Select a note to read and edit it here.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })
})
