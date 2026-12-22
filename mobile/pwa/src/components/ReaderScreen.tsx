import { useEffect, useState } from 'react'
import type { NoteContent, NotePath } from '../vault/types'
import type { VaultClient } from '../vault/VaultClient'
import { formatTimestamp } from '../lib/time'
import { errorMessage } from '../lib/errors'
import { MarkdownView } from './MarkdownView'

interface ReaderScreenProps {
  client: VaultClient
  path: NotePath
  onBack: () => void
}

/**
 * One note, rendered. Loads its own content so Browse stays a cheap summary
 * list; loading is derived (loaded request vs current path), never stored.
 */
export function ReaderScreen({ client, path, onBack }: ReaderScreenProps) {
  const [note, setNote] = useState<NoteContent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedFor, setLoadedFor] = useState<NotePath | null>(null)

  useEffect(() => {
    let cancelled = false
    client
      .readNote(path)
      .then((next) => {
        if (cancelled) return
        setNote(next)
        setError(null)
        setLoadedFor(path)
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setError(errorMessage(cause))
        setLoadedFor(path)
      })
    return () => {
      cancelled = true
    }
  }, [client, path])

  const loading = loadedFor !== path

  return (
    <section className="screen" aria-label="Reader">
      <button className="back-button" type="button" onClick={onBack}>
        ← Browse
      </button>
      {loading ? (
        <p className="screen-status">Loading note…</p>
      ) : error !== null ? (
        <>
          <p className="screen-status error" role="alert">
            {error}
          </p>
          <button className="ghost-button" type="button" onClick={onBack}>
            Back to Browse
          </button>
        </>
      ) : note !== null ? (
        <article className="reader-article">
          <h1 className="reader-title">{note.title}</h1>
          <p className="note-meta">
            {note.path} · {formatTimestamp(note.modified)}
          </p>
          <MarkdownView markdown={note.markdown} />
        </article>
      ) : null}
    </section>
  )
}
