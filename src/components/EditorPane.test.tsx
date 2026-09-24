import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Note } from '../vault/types'
import { EditorPane } from './EditorPane'

// The CM6 wrapper is exercised in its own test file; these tests target the
// pane wiring (dirty state, toggle, save, errors), so the editor stands in as
// a textarea with the same contract.
vi.mock('./MarkdownEditor', () => ({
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

const UNSAVED_TITLE = 'This note has unsaved changes'

describe('EditorPane', () => {
  it('shows the empty-state prompt when no note is selected', () => {
    render(<EditorPane
      note={null}
      draftBody={null}
      saving={false}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(screen.getByRole('region', { name: 'Editor' })).toHaveTextContent(
      'Select a note to read and edit it here.',
    )
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('renders the note title, path, and body source', () => {
    render(<EditorPane
      note={makeNote()}
      draftBody={null}
      saving={false}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(screen.getByRole('heading', { name: 'Standup' })).toBeVisible()
    expect(screen.getByText('meetings/standup.md')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Note source' })).toHaveValue(
      '# Standup\n\nNotes from today.',
    )
  })

  it('keeps Save disabled while clean, and marks the note dirty once a draft differs', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = render(<EditorPane
      note={makeNote()}
      draftBody={null}
      saving={false}
      actionError={null}
      onChange={onChange}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    await user.type(screen.getByRole('textbox', { name: 'Note source' }), 'x')
    expect(onChange).toHaveBeenCalled()

    rerender(<EditorPane
      note={makeNote()}
      draftBody="# Standup\n\nNotes from today.x"
      saving={false}
      actionError={null}
      onChange={onChange}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(save).toBeEnabled()
    expect(screen.getByTitle(UNSAVED_TITLE)).toBeVisible()
  })

  it('reverts to clean when the draft matches the saved body again', () => {
    const note = makeNote()
    const { rerender } = render(<EditorPane
      note={note}
      draftBody="# Standup\n\nNotes from today.x"
      saving={false}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()

    rerender(<EditorPane
      note={note}
      draftBody={note.body}
      saving={false}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByTitle(UNSAVED_TITLE)).toBeNull()
  })

  it('disables Save while a save is in flight', () => {
    render(<EditorPane
      note={makeNote()}
      draftBody="draft"
      saving={true}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })

  it('toggles to the rendered preview and back to source', async () => {
    const user = userEvent.setup()
    render(<EditorPane
      note={makeNote()}
      draftBody={'# Rendered heading\n\nbody text'}
      saving={false}
      actionError={null}
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={() => undefined}
    />)

    await user.click(screen.getByRole('button', { name: 'Preview' }))

    expect(
      screen.getByRole('heading', { level: 1, name: 'Rendered heading' }),
    ).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Note source' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Source' }))

    expect(screen.getByRole('textbox', { name: 'Note source' })).toBeVisible()
  })

  it('surfaces and dismisses action errors', async () => {
    const user = userEvent.setup()
    const onDismissError = vi.fn()
    render(<EditorPane
      note={makeNote()}
      draftBody={null}
      saving={false}
      actionError="disk full"
      onChange={() => undefined}
      onSave={() => undefined}
      onDismissError={onDismissError}
    />)

    expect(screen.getByRole('alert')).toHaveTextContent('disk full')

    await user.click(screen.getByRole('button', { name: 'Dismiss error' }))

    expect(onDismissError).toHaveBeenCalledOnce()
  })
})
