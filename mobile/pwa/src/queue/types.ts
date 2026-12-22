import type { CaptureDraft } from '../vault/types'

/** A capture waiting on-device until the Mac is reachable again (spec §Capture flow). */
export interface QueuedCapture {
  draft: CaptureDraft
  /** Epoch ms when the capture was queued. */
  queuedAt: number
}
