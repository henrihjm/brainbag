import type { CaptureDraft } from '../vault/types'
import type { QueuedCapture } from './types'
import { MockCaptureQueue } from './MockCaptureQueue'

/**
 * The offline capture queue seam — same convention as the vault seam: one
 * interface, mock today, real implementation from the wiring PR. The wiring
 * PR backs this with IndexedDB (iOS storage is evictable; the queue must
 * survive app kills) and drives flush on visibility/focus/online/start.
 */
export interface CaptureQueue {
  /** Pending captures, oldest first — the spec's flush order. */
  peekAll(): Promise<QueuedCapture[]>
  /** Park a capture that could not be written. */
  enqueue(draft: CaptureDraft): Promise<void>
  /** Drop a capture — only ever after a server ack (per-item transactional). */
  remove(id: string): Promise<void>
  /** Current pending count, for the badge. */
  count(): Promise<number>
  /** Subscribe to queue changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void
}

/**
 * Injectable for tests and component development. The wiring PR replaces this
 * with the IndexedDB queue; until then the badge reads the in-memory mock.
 */
export function createCaptureQueue(): CaptureQueue {
  return new MockCaptureQueue()
}
