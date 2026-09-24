import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Note, VaultChangedEvent } from '../vault/types'
import { EditorPane } from './EditorPane'

// The CM6 wrapper is exercised in its own test file; these tests target the
// pane wiring (dirty state, toggle, save, conflict, errors), so the editor
// stands in as a textarea with the same contract.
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

function renderPane(overrides: {
  note?: Note | null
  draftBody?: string | null
  saving?: boolean
  actionError?: string | null
  conflict?: VaultChangedEvent | null
  onChange?: (body: string) => void
  onSave?: () => void
  onDismissError?: () => void
  onConflictReload?: () => void
  onConflictOverwrite?: () => void
  onRequestDelete?: () => void
} = {}): {
  note: Note | null
  rerender: (next: { draftBody: string | null }) => void
} {
  const note = 'note' in overrides ? overrides.note ?? null : makeNote()
  const props = {
    note,
    draftBody: overrides.draftBody ?? null,
    saving: overrides.saving ?? false,
    actionError: overrides.actionError ?? null,
    conflict: overrides.conflict ?? null,
    onChange: overrides.onChange ?? (() => undefined),
    onSave: overrides.onSave ?? (() => undefined),
    onDismissError: overrides.onDismissError ?? (() => undefined),
    onConflictReload: overrides.onConflictReload ?? (() => undefined),
    onConflictOverwrite: overrides.onConflictOverwrite ?? (() => undefined),
    onRequestDelete: overrides.onRequestDelete ?? (() => undefined),
  }
  const view = render(<EditorPane {...props} />)
  return {
    note,
    rerender: (next: { draftBody: string | null }) => {
      view.rerender(<EditorPane {...props} draftBody={next.draftBody} />)
    },
  }
}

describe('EditorPane', () => {
  it('shows the empty-state prompt when no note is selected', () => {
    renderPane({ note: null })

    expect(screen.getByRole('region', { name: 'Editor' })).toHaveTextContent(
      'Select a note to read and edit it here.',
    )
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('renders the note title, path, and body source', () => {
    renderPane()

    expect(screen.getByRole('heading', { name: 'Standup' })).toBeVisible()
    expect(screen.getByText('meetings/standup.md')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Note source' })).toHaveValue(
      '# Standup\n\nNotes from today.',
    )
  })

  it('keeps Save disabled while clean, and marks the note dirty once a draft differs', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const { rerender } = renderPane({ onChange })

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    await user.type(screen.getByRole('textbox', { name: 'Note source' }), 'x')
    expect(onChange).toHaveBeenCalled()

    rerender({ draftBody: '# Standup\n\nNotes from today.x' })

    expect(save).toBeEnabled()
    expect(screen.getByTitle(UNSAVED_TITLE)).toBeVisible()
  })

  it('reverts to clean when the draft matches the saved body again', () => {
    const { note, rerender } = renderPane({ draftBody: '# Standup\n\nNotes from today.x' })

    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()

    rerender({ draftBody: note?.body ?? null })

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByTitle(UNSAVED_TITLE)).toBeNull()
  })

  it('disables Save while a save is in flight', () => {
    renderPane({ draftBody: 'draft', saving: true })

    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  })

  it('toggles to the rendered preview and back to source', async () => {
    const user = userEvent.setup()
    renderPane({ draftBody: '# Rendered heading\n\nbody text' })

    await user.click(screen.getByRole('button', { name: 'Preview' }))

    expect(screen.getByRole('heading', { level: 1, name: 'Rendered heading' })).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Note source' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Source' }))

    expect(screen.getByRole('textbox', { name: 'Note source' })).toBeVisible()
  })

  it('shows the conflict banner above the editor with both outs wired', async () => {
    const user = userEvent.setup()
    const onConflictReload = vi.fn()
    const onConflictOverwrite = vi.fn()
    renderPane({
      draftBody: 'local draft',
      conflict: { kind: 'modified', path: 'meetings/standup.md', at: 1758700001 },
      onConflictReload,
      onConflictOverwrite,
    })

    const banner = screen.getByRole('alert')
    expect(banner).toHaveTextContent('meetings/standup.md')
    expect(banner).toHaveTextContent('via watch event')

    await user.click(screen.getByRole('button', { name: 'Overwrite' }))
    expect(onConflictOverwrite).toHaveBeenCalledOnce()
    expect(onConflictReload).not.toHaveBeenCalled()
  })

  it('opens the delete confirmation through App when Delete is clicked', async () => {
    const user = userEvent.setup()
    const onRequestDelete = vi.fn()
    renderPane({ onRequestDelete })

    await user.click(screen.getByRole('button', { name: 'Delete Standup' }))

    expect(onRequestDelete).toHaveBeenCalledOnce()
  })

  it('surfaces and dismisses action errors', async () => {
    const user = userEvent.setup()
    const onDismissError = vi.fn()
    renderPane({ actionError: 'disk full', onDismissError })

    expect(screen.getByRole('alert')).toHaveTextContent('disk full')

    await user.click(screen.getByRole('button', { name: 'Dismiss error' }))

    expect(onDismissError).toHaveBeenCalledOnce()
  })
})
