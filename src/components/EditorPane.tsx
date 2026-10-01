// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { Note } from '../vault/types'

interface EditorPaneProps {
  note: Note | null
}

/**
 * Center pane placeholder. The CodeMirror 6 source editor with a preview
 * toggle lands in a follow-up PR; until then the pane shows the selected
 * note's body read-only so the shell is honestly incomplete, not fake.
 */
export function EditorPane({ note }: EditorPaneProps) {
  if (note === null) {
    return (
      <section className="pane editor" aria-label="Editor">
        <div className="pane-empty">Select a note to read it here.</div>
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
        The Markdown source editor (CodeMirror 6) with a preview toggle lands in a follow-up
        PR — the note body is untouched.
      </p>
    </section>
  )
}
