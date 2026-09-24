import type {
  CaptureDraft,
  CaptureResult,
  NoteContent,
  NotePath,
  NoteSummary,
  SearchHit,
  VaultStatus,
} from './types'
import { MockVaultClient } from './MockVaultClient'

/**
 * The one seam between the mobile UI and the vault backend (mobile spec,
 * art_grmEfFko) — the mobile counterpart of the root app's VaultClient.
 *
 * UI components must depend only on this interface. Today the only
 * implementation is the in-memory mock so the shell is reviewable before any
 * backend wiring; the wiring PR adds the HTTP client against `brainbag serve`.
 */
export interface VaultClient {
  /** Vault path and search availability. Drives the degraded banner. */
  vaultStatus(): Promise<VaultStatus>
  /** Write a capture into the vault. Rejects with VaultError when it cannot. */
  capture(draft: CaptureDraft): Promise<CaptureResult>
  /** All notes, most recently modified first. */
  listNotes(): Promise<NoteSummary[]>
  /** One note's Markdown body. */
  readNote(path: NotePath): Promise<NoteContent>
  /**
   * Search through the supervised basic-memory child. Rejects with
   * VaultError('unreachable') when the child is down — never silently [].
   */
  search(query: string): Promise<SearchHit[]>
}

/**
 * Injectable for tests and component development. The wiring PR replaces this
 * with the HTTP client against `brainbag serve`; until then the shell runs on
 * the in-memory mock so nothing pretends to be wired.
 */
export function createVaultClient(): VaultClient {
  return new MockVaultClient()
}
