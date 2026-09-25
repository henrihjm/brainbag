import { useMemo, useState } from 'react'
import type { Note } from '../vault/types'

interface NotesSidebarProps {
  notes: Note[]
  loading: boolean
  error: string | null
  selectedPath: string | null
  vaultPath: string | null
  onSelect: (note: Note) => void
  onRetry: () => void
  onHelp: () => void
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
 * follow-up PR and replaces this with client.search(). Refresh re-lists the
 * vault so notes written by AI tools or editors show up before the watcher
 * lands.
 */
export function NotesSidebar({
  notes,
  loading,
  error,
  selectedPath,
  vaultPath,
  onSelect,
  onRetry,
  onHelp,
}: NotesSidebarProps) {
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)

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

  return (
    <nav className="pane sidebar" aria-label="Notes sidebar">
      <div className="sidebar-top">
        <span className="brand">PT</span>
        <button type="button" className="help-button" onClick={onHelp}>
          How to use
        </button>
      </div>
      <input
        className="search-input"
        type="search"
        placeholder="Search notes…"
        aria-label="Search notes"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
      />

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

      <div className="notes-heading">
        <h2>Notes</h2>
        <button
          type="button"
          className="refresh-button"
          onClick={onRetry}
          disabled={loading}
          title="Re-read the vault folder to pick up notes written outside the app"
        >
          Refresh
        </button>
      </div>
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
        <div className="empty-state">
          <p>
            This vault has no notes yet. Notes your AI tools write — or any .md file you add —
            will appear here.
          </p>
          <p>
            Try it: in Claude Code, say <em>“Remember that I’m using PT as my knowledge
            layer”</em>, then press Refresh.
          </p>
          <button type="button" onClick={onHelp}>
            How to use
          </button>
        </div>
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
