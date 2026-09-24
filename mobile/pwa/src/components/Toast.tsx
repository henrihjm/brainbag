interface ToastProps {
  message: string | null
}

/**
 * Transient confirmation, aria-live so screen readers hear it too. The copy
 * says what actually happened: the note was captured, nothing more.
 */
export function Toast({ message }: ToastProps) {
  if (message === null) {
    return null
  }
  return (
    <div className="toast" role="status" aria-live="polite">
      {message}
    </div>
  )
}
