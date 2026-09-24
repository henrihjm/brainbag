import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { useEffect, useRef } from 'react'

interface MarkdownEditorProps {
  value: string
  /** Called with the full document text on every edit. */
  onChange: (next: string) => void
}

/**
 * CodeMirror 6 source editor for a note body (spec: Markdown source editor
 * with preview toggle). The parent owns the text — draft state lives in App —
 * so this component is a controlled view: internal edits bubble up through
 * `onChange`, and an external `value` change replaces the document (auto-reload,
 * conflict reload).
 */
export function MarkdownEditor({ value, onChange }: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<EditorView | null>(null)

  // The EditorView is created once per mount, but `onChange` may be a new
  // function on every parent render; a latest-callback ref keeps the closure
  // in the update listener fresh without tearing down the view.
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const host = hostRef.current
    if (host === null) {
      return
    }
    const view = new EditorView({
      doc: value,
      extensions: [
        basicSetup,
        markdown(),
        EditorView.lineWrapping,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString())
          }
        }),
      ],
      parent: host,
    })
    viewRef.current = view
    return () => {
      viewRef.current = null
      view.destroy()
    }
    // The view is created once; document updates flow through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const view = viewRef.current
    if (view === null) {
      return
    }
    const current = view.state.doc.toString()
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } })
    }
  }, [value])

  return <div ref={hostRef} className="codemirror-host" aria-label="Note source" />
}
