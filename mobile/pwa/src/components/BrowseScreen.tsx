import type { NotePath, NoteSummary } from '../vault/types'
import { formatTimestamp } from '../lib/time'

interface BrowseScreenProps {
  notes: NoteSummary[]
  loading: boolean
  error: string | null
  onOpen: (path: NotePath) => void
  onRetry: () => void
}

/**
 * Vault list, newest first — App owns the notes state and hands it down.
 * Loading, empty, and error are first-class states: an offline vault or a
 * fresh install must look intentional, not broken.
 */
export function BrowseScreen({ notes, loading, error, onOpen, onRetry }: BrowseScreenProps) {
  if (loading) {
    return (
      <section className="screen" aria-label="Browse">
        <p className="screen-status">Loading notes…</p>
      </section>
    )
  }
  if (error !== null) {
    return (
      <section className="screen" aria-label="Browse">
        <p className="screen-status error" role="alert">
          {error}
        </p>
        <button className="ghost-button" type="button" onClick={onRetry}>
          Retry
        </button>
      </section>
    )
  }
  if (notes.length === 0) {
    return (
      <section className="screen" aria-label="Browse">
        <p className="screen-status">No notes yet. Captured notes appear here.</p>
      </section>
    )
  }
  return (
    <section className="screen" aria-label="Browse">
      <ul className="note-list">
        {notes.map((note) => (
          <li key={note.path}>
            <button
              type="button"
              className="note-item"
              onClick={() => onOpen(note.path)}
            >
              <span className="note-title">{note.title}</span>
              <span className="note-meta">
                {note.path} · {formatTimestamp(note.modified)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
