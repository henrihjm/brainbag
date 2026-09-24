import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Note } from '../vault/types'
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog'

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

describe('ConfirmDeleteDialog', () => {
  it('names the note, its path, and the permanence of deletion', () => {
    render(
      <ConfirmDeleteDialog
        note={makeNote()}
        busy={false}
        error={null}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    )

    const dialog = screen.getByRole('dialog', { name: 'Delete “Standup”?' })
    expect(dialog).toBeVisible()
    expect(dialog).toHaveTextContent('meetings/standup.md')
    expect(dialog).toHaveTextContent('deleted permanently')
  })

  it('invokes onConfirm when Delete note is clicked', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(
      <ConfirmDeleteDialog
        note={makeNote()}
        busy={false}
        error={null}
        onConfirm={onConfirm}
        onCancel={() => undefined}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Delete note' }))

    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('invokes onCancel when Cancel is clicked', async () => {
    const user = userEvent.setup()
    const onCancel = vi.fn()
    render(
      <ConfirmDeleteDialog
        note={makeNote()}
        busy={false}
        error={null}
        onConfirm={() => undefined}
        onCancel={onCancel}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('disables both buttons and shows a busy label while a delete is in flight', () => {
    render(
      <ConfirmDeleteDialog
        note={makeNote()}
        busy={true}
        error={null}
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    )

    expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  })

  it('shows the failure inside the dialog as an alert', () => {
    render(
      <ConfirmDeleteDialog
        note={makeNote()}
        busy={false}
        error="disk refused"
        onConfirm={() => undefined}
        onCancel={() => undefined}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('disk refused')
  })
})
