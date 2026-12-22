import { useState, type FormEvent } from 'react'
import type { CaptureDraft } from '../vault/types'

interface CaptureScreenProps {
  /** Resolves when the capture is written; rejections surface as inline error. */
  onCapture: (draft: CaptureDraft) => Promise<void>
}

/**
 * Capture first — the default screen (spec §Client shape). One job: never
 * lose the thought. The title is optional and falls back to the body's first
 * line; the body is required, so the submit button never sends an empty note.
 */
export function CaptureScreen({ onCapture }: CaptureScreenProps) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const canSubmit = body.trim() !== '' && !submitting

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!canSubmit) {
      return
    }
    setSubmitting(true)
    setError(null)
    const draft: CaptureDraft = {
      id: crypto.randomUUID(),
      title: title.trim() === '' ? firstLine(body) : title.trim(),
      text: body,
      folder: 'captures',
    }
    try {
      await onCapture(draft)
      setTitle('')
      setBody('')
    } catch {
      // The client's rejection already said why; the form keeps the text so
      // the thought is not lost.
      setError('Capture failed — the note was not saved. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form className="capture-screen" onSubmit={handleSubmit} aria-label="Capture">
      <label className="field-label" htmlFor="capture-title">
        Title
      </label>
      <input
        id="capture-title"
        className="field"
        type="text"
        placeholder="Optional — first line becomes it"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <label className="field-label" htmlFor="capture-body">
        Note
      </label>
      <textarea
        id="capture-body"
        className="field body"
        placeholder="A thought worth keeping…"
        rows={8}
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {error !== null && (
        <p className="screen-error" role="alert">
          {error}
        </p>
      )}
      <button className="capture-button" type="submit" disabled={!canSubmit}>
        Capture
      </button>
    </form>
  )
}

function firstLine(text: string): string {
  const line = text.split('\n', 1)[0]?.trim() ?? ''
  return line === '' ? 'Untitled note' : line
}
