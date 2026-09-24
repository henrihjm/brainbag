import { useState } from 'react'
import type { Note, VaultChangedEvent } from '../vault/types'
import { ConflictBanner } from './ConflictBanner'
import { MarkdownEditor } from './MarkdownEditor'
import { MarkdownPreview } from './MarkdownPreview'

interface EditorPaneProps {
  note: Note | null
  /** Unsaved body text held by App; null when clean (the editor mirrors the note). */
  draftBody: string | null
  saving: boolean
  /** Failure of the last save action, shown until dismissed or superseded. */
  actionError: string | null
  /** External change to this note while a draft existed; null when none. */
  conflict: VaultChangedEvent | null
  onChange(body: string): void
  onSave(): void
  onDismissError(): void
  /** Discard the local draft and load the version now on disk. */
  onConflictReload(): void
  /** Keep the local draft and write it over the version on disk. */
  onConflictOverwrite(): void
  /** Ask App to open the delete confirmation for this note. */
  onRequestDelete(): void
}

/**
 * Center pane: the selected note's Markdown source (CodeMirror 6) with a
 * preview toggle. App owns the draft and the save action; this pane renders
 * the editing states — clean (Save disabled), dirty (unsaved marker + Save
 * enabled), and save failures.
 */
export function EditorPane({
  note,
  draftBody,
  saving,
  actionError,
  conflict,
  onChange,
  onSave,
  onDismissError,
  onConflictReload,
  onConflictOverwrite,
  onRequestDelete,
}: EditorPaneProps) {
  const [mode, setMode] = useState<'source' | 'preview'>('source')

  if (note === null) {
    return (
      <section className="pane editor" aria-label="Editor">
        <div className="pane-empty">Select a note to read and edit it here.</div>
      </section>
    )
  }

  const dirty = draftBody !== null && draftBody !== note.body

  return (
    <section className="pane editor" aria-label="Editor">
      {conflict !== null && (
        <ConflictBanner
          event={conflict}
          onReload={onConflictReload}
          onOverwrite={onConflictOverwrite}
        />
      )}
      <header className="editor-header">
        <div className="editor-title-row">
          <div className="editor-title">
            <h2>
              {note.title}
              {dirty && (
                <span className="unsaved-marker" title="This note has unsaved changes">
                  ●
                </span>
              )}
            </h2>
            <p className="note-path">{note.path}</p>
          </div>
          <div className="editor-actions">
            <div className="mode-toggle" role="group" aria-label="Editor mode">
              <button
                type="button"
                aria-pressed={mode === 'source'}
                onClick={() => setMode('source')}
              >
                Source
              </button>
              <button
                type="button"
                aria-pressed={mode === 'preview'}
                onClick={() => setMode('preview')}
              >
                Preview
              </button>
            </div>
            <button type="button" className="primary" onClick={onSave} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className="danger"
              onClick={onRequestDelete}
              disabled={saving}
              aria-label={`Delete ${note.title}`}
            >
              Delete
            </button>
          </div>
        </div>
        {actionError !== null && (
          <div className="action-error" role="alert">
            <span>{actionError}</span>
            <button
              type="button"
              className="action-error-close"
              aria-label="Dismiss error"
              onClick={onDismissError}
            >
              ×
            </button>
          </div>
        )}
      </header>
      {mode === 'source' ? (
        <MarkdownEditor value={draftBody ?? note.body} onChange={onChange} />
      ) : (
        <MarkdownPreview body={draftBody ?? note.body} />
      )}
    </section>
  )
}
