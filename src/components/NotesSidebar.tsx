import { useMemo, useState } from 'react'
import type { Note } from '../vault/types'
import { errorMessage } from '../errors'
import { isPathTaken, notePathFromTitle } from '../notePath'

interface NotesSidebarProps {
  notes: Note[]
  loading: boolean
  error: string | null
  selectedPath: string | null
  vaultPath: string | null
  onSelect: (note: Note) => void
  onRetry: () => void
  /**
   * Create a note at the given vault-relative path. Rejects on failure; the
   * create form surfaces the rejection inline (the user's focus is there).
   */
  onCreate: (path: string, title: string) => Promise<void>
}

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
})

function folderOf(notePath: string): string {
  const separator = notePath.lastIndexOf('/')
  return separator === -1 ? '' : notePath.slice(0, separator)
}

function folderLabel(folder: string): string {
  return folder === '' ? '(vault root)' : folder
}

function formatDate(epochSeconds: number): string {
  return dateFormatter.format(new Date(epochSeconds * 1000))
}

/**
 * Left pane: search box, folders, tag chips, and the note list. The search box
 * filters the loaded list client-side; core full-text search lands in a
 * follow-up PR and replaces this with client.search().
 */
export function NotesSidebar({
  notes,
  loading,
  error,
  selectedPath,
  vaultPath,
  onSelect,
  onRetry,
  onCreate,
}: NotesSidebarProps) {
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createTitle, setCreateTitle] = useState('')
  const [createError, setCreateError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const folders = useMemo(() => {
    return [...new Set(notes.map((note) => folderOf(note.path)))].sort()
  }, [notes])

  const tags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const note of notes) {
      for (const tagName of note.tags) {
        counts.set(tagName, (counts.get(tagName) ?? 0) + 1)
      }
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [notes])

  const visible = notes.filter((note) => {
    if (folder !== null && folderOf(note.path) !== folder) return false
    if (tag !== null && !note.tags.includes(tag)) return false
    if (query !== '' && !note.title.toLowerCase().includes(query.toLowerCase())) return false
    return true
  })

  function toggleFolder(candidate: string | null): void {
    setFolder((current) => (current === candidate ? null : candidate))
  }

  function toggleTag(candidate: string): void {
    setTag((current) => (current === candidate ? null : candidate))
  }

  function closeCreate(): void {
    setCreateOpen(false)
    setCreateTitle('')
    setCreateError(null)
  }

  async function submitCreate(): Promise<void> {
    const path = notePathFromTitle(createTitle)
    if (path === null) {
      setCreateError('Give the note a title first.')
      return
    }
    if (isPathTaken(path, notes)) {
      setCreateError(`A note named ${path} already exists.`)
      return
    }
    setCreating(true)
    try {
      await onCreate(path, createTitle.trim())
      closeCreate()
    } catch (cause: unknown) {
      setCreateError(errorMessage(cause))
    } finally {
      setCreating(false)
    }
  }

  return (
    <nav className="pane sidebar" aria-label="Notes sidebar">
      <input
        className="search-input"
        type="search"
        placeholder="Search notes…"
        aria-label="Search notes"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />

      {createOpen ? (
        <form
          className="create-note-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submitCreate()
          }}
        >
          <input
            className="create-input"
            aria-label="Note title"
            placeholder="Note title"
            value={createTitle}
            autoFocus
            disabled={creating}
            onChange={(event) => {
              setCreateTitle(event.currentTarget.value)
              setCreateError(null)
            }}
          />
          {createError !== null && <p className="pick-error" role="alert">{createError}</p>}
          <div className="create-buttons">
            <button type="submit" className="primary" disabled={creating}>
              Create
            </button>
            <button type="button" onClick={closeCreate} disabled={creating}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="new-note" onClick={() => setCreateOpen(true)}>
          New note
        </button>
      )}

      <h2>Folders</h2>
      <div className="folder-list">
        <button
          type="button"
          className={`folder-item${folder === null ? ' active' : ''}`}
          onClick={() => toggleFolder(null)}
        >
          All notes ({notes.length})
        </button>
        {folders.map((name) => (
          <button
            key={name}
            type="button"
            className={`folder-item${folder === name ? ' active' : ''}`}
            onClick={() => toggleFolder(name)}
          >
            {folderLabel(name)}
          </button>
        ))}
      </div>

      {tags.length > 0 && <h2>Tags</h2>}
      {tags.length > 0 && (
        <div className="tag-list">
          {tags.map(([tagName, count]) => (
            <button
              key={tagName}
              type="button"
              title={`${count} note${count === 1 ? '' : 's'}`}
              className={`tag-chip${tag === tagName ? ' active' : ''}`}
              onClick={() => toggleTag(tagName)}
            >
              #{tagName}
            </button>
          ))}
        </div>
      )}

      <h2>Notes</h2>
      {loading ? (
        <p className="empty-state" role="status">
          Loading notes…
        </p>
      ) : error !== null ? (
        <div className="empty-state" role="alert">
          <p>Couldn’t load notes: {error}</p>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : notes.length === 0 ? (
        <p className="empty-state">
          This vault has no notes yet. Notes your AI tools write — or any .md file you add —
          will appear here.
        </p>
      ) : visible.length === 0 ? (
        <p className="empty-state">No notes match the current filters.</p>
      ) : (
        <ul className="note-list">
          {visible.map((note) => (
            <li key={note.path}>
              <button
                type="button"
                className={`note-item${selectedPath === note.path ? ' active' : ''}`}
                onClick={() => onSelect(note)}
              >
                <h3>{note.title}</h3>
                <p className="note-meta">
                  {folderLabel(folderOf(note.path))} · {formatDate(note.updatedAt)}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}

      {vaultPath !== null && (
        <p className="sidebar-footer" title={vaultPath}>
          {vaultPath}
        </p>
      )}
    </nav>
  )
}
