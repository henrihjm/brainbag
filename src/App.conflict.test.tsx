import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { MockVaultClient } from './vault/MockVaultClient'
import type { Note, NoteDoc } from './vault/types'

// The CM6 wrapper is exercised in its own test file; the conflict flows run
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

const EXTERNAL_BODY = '# Standup\n\nREWRITTEN BY ANOTHER TOOL'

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

  writeNote(path: string, doc: NoteDoc): Promise<Note> {
    this.writes.push({ path, doc })
    return super.writeNote(path, doc)
  }
}

/**
 * Simulates an external writer (Claude, Cursor, CLI): mutate the vault store,
 * then fire the watcher event the change would produce. The mock's writeNote
 * does not emit on its own — exactly like the real core, where the watcher
 * observes whatever wrote the file.
 */
async function externalWrite(
  client: SpyVaultClient,
  event: { kind: 'created' | 'modified' | 'deleted'; path: string },
): Promise<void> {
  await act(async () => {
    await client.writeNote(event.path, { tags: [], body: EXTERNAL_BODY })
    client.emit({ ...event, at: 1758700099 })
  })
}

describe('App — conflict flow', () => {
  it('auto-reloads a clean note when it changes on disk', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    expect(editor).toHaveValue('# Standup\n\nNotes from today.')

    await externalWrite(client, { kind: 'modified', path: 'meetings/standup.md' })

    await waitFor(() => expect(editor).toHaveValue(EXTERNAL_BODY))
    // Auto-reload is not a conflict — no banner, still clean.
    expect(screen.queryByText(/via watch event/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('shows the conflict banner and keeps the local draft when dirty', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' and my local edits')

    await externalWrite(client, { kind: 'modified', path: 'meetings/standup.md' })

    const banner = await screen.findByRole('alert')
    expect(banner).toHaveTextContent('meetings/standup.md')
    expect(banner).toHaveTextContent('via watch event')
    // The local text stays in the editor — no silent overwrite, no silent loss.
    expect(editor).toHaveValue('# Standup\n\nNotes from today. and my local edits')
  })

  it('Reload discards the draft and loads the version now on disk', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' and my local edits')
    await externalWrite(client, { kind: 'modified', path: 'meetings/standup.md' })

    await user.click(await screen.findByRole('button', { name: 'Reload' }))

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(await screen.findByRole('textbox', { name: 'Note source' })).toHaveValue(
      EXTERNAL_BODY,
    )
    expect(client.writes).toHaveLength(1) // only the simulated external write
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('Overwrite writes the local draft over the disk version', async () => {
    const user = userEvent.setup()
    const client = new SpyVaultClient([makeNote()])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' and my local edits')
    await externalWrite(client, { kind: 'modified', path: 'meetings/standup.md' })

    await user.click(await screen.findByRole('button', { name: 'Overwrite' }))

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(client.writes[1]).toEqual({
      path: 'meetings/standup.md',
      doc: { tags: ['work'], body: '# Standup\n\nNotes from today. and my local edits' },
    })
    expect(await screen.findByRole('textbox', { name: 'Note source' })).toHaveValue(
      '# Standup\n\nNotes from today. and my local edits',
    )
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('ignores changes to notes that are not selected', async () => {
    const user = userEvent.setup()
    const other = makeNote({ path: 'ideas/spark.md', title: 'Spark', body: '# Spark' })
    const client = new SpyVaultClient([makeNote(), other])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' my edit')

    await externalWrite(client, { kind: 'modified', path: 'ideas/spark.md' })

    // A beat for any wrongly-armed conflict to surface.
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(editor).toHaveValue('# Standup\n\nNotes from today. my edit')
  })

  it('clears the conflict when switching notes', async () => {
    const user = userEvent.setup()
    const other = makeNote({ path: 'ideas/spark.md', title: 'Spark', body: '# Spark' })
    const client = new SpyVaultClient([makeNote(), other])
    render(<App client={client} />)

    await user.click(await screen.findByRole('button', { name: /Standup/ }))
    const editor = await screen.findByRole('textbox', { name: 'Note source' })
    await user.type(editor, ' my edit')
    await externalWrite(client, { kind: 'modified', path: 'meetings/standup.md' })
    await screen.findByRole('alert')

    await user.click(screen.getByRole('button', { name: /Spark/ }))

    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByRole('heading', { level: 2, name: 'Spark' })).toBeVisible()
    // The abandoned draft does not follow the new note into the editor.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
