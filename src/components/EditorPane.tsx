import type { Note } from '../vault/types'

interface EditorPaneProps {
  note: Note | null
  onHelp: () => void
}

/**
 * Center pane placeholder. The CodeMirror 6 source editor with a preview
 * toggle lands in a follow-up PR; until then the pane shows the selected
 * note's body read-only so the shell is honestly incomplete, not fake.
 */
export function EditorPane({ note, onHelp }: EditorPaneProps) {
  if (note === null) {
    return (
      <section className="pane editor" aria-label="Editor">
        <div className="pane-empty">
          <p>Select a note to read it here.</p>
          <button type="button" className="help-button" onClick={onHelp}>
            New here? How to use PT
          </button>
        </div>
      </section>
    )
  }
  return (
    <section className="pane editor" aria-label="Editor">
      <header className="editor-header">
        <h2>{note.title}</h2>
        <p className="note-path">{note.path}</p>
      </header>
      <pre className="editor-body">{note.body}</pre>
      <p className="editor-hint">
        Read-only for now: edit this file in any editor and press Refresh. The Markdown source
        editor (CodeMirror 6) with a preview toggle lands in a follow-up PR.
      </p>
    </section>
  )
}
