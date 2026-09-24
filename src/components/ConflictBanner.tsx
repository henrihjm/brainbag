import type { VaultChangedEvent } from '../vault/types'

interface ConflictBannerProps {
  /** The external watch event that collided with the unsaved draft. */
  event: VaultChangedEvent
  /** Discard the local draft and load the version now on disk. */
  onReload: () => void
  /** Keep the local draft and write it over the version on disk. */
  onOverwrite: () => void
}

/**
 * Shown when the selected note changed on disk while the editor held unsaved
 * edits. The local text stays in the editor; the banner names what the
 * watcher saw — honestly as a watch event, since the app cannot know which
 * tool wrote — and offers exactly two outs.
 */
export function ConflictBanner({ event, onReload, onOverwrite }: ConflictBannerProps) {
  return (
    <div className="conflict-banner" role="alert">
      <p className="conflict-title">
        <strong>{event.path}</strong> was {event.kind} outside the editor while you had
        unsaved edits (via watch event). Your edits are kept in the editor below.
      </p>
      <div className="conflict-actions">
        <button type="button" className="conflict-overwrite" onClick={onOverwrite}>
          Overwrite
        </button>
        <button type="button" className="conflict-reload" onClick={onReload}>
          Reload
        </button>
      </div>
    </div>
  )
}
