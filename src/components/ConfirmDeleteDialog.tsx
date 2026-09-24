import type { Note } from '../vault/types'

interface ConfirmDeleteDialogProps {
  /** The note awaiting deletion; its title and path are named in the copy. */
  note: Note
  /** Delete in flight — both buttons disable. */
  busy: boolean
  /** Failure of the last confirm; shown inside the dialog, which stays open. */
  error: string | null
  onConfirm(): void
  onCancel(): void
}

/**
 * Confirmation for note deletion. Deletion is permanent in this milestone —
 * no trash, no undo — so the dialog names the note, says so, and offers
 * exactly Cancel and Delete.
 */
export function ConfirmDeleteDialog({
  note,
  busy,
  error,
  onConfirm,
  onCancel,
}: ConfirmDeleteDialogProps) {
  return (
    <div className="dialog-overlay">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        className="dialog"
      >
        <h2 id="confirm-delete-title" className="dialog-title">
          Delete “{note.title}”?
        </h2>
        <p className="dialog-body">
          <strong>{note.path}</strong> will be deleted permanently. There is no
          trash and no undo — the activity log is the only record that it
          existed.
        </p>
        {error !== null && (
          <p role="alert" className="dialog-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="dialog-cancel" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="dialog-confirm" onClick={onConfirm} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete note'}
          </button>
        </div>
      </div>
    </div>
  )
}
