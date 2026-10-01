// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type {
  McpClient,
  Note,
  NoteDoc,
  SearchHit,
  VaultChangedEvent,
  VaultStatus,
} from './types'
import { HttpVaultClient } from './HttpVaultClient'
import { TauriVaultClient } from './TauriVaultClient'

/**
 * The one seam between the UI and the vault core (PT spec, art_rI2MexI2).
 *
 * Three implementations share this interface:
 * - TauriVaultClient — Tauri IPC in the packaged app.
 * - HttpVaultClient  — the dev-server middleware in plain-browser mode.
 * - MockVaultClient  — in-memory, for tests and component development.
 *
 * UI components must depend only on this interface.
 */
export interface VaultClient {
  /** Current vault configuration and whether the folder exists. */
  vaultStatus(): Promise<VaultStatus>
  /** Point the session at a vault folder. Rejects if the path is not a directory. */
  pickVault(path: string): Promise<VaultStatus>
  /** All notes, most recently updated first. */
  listNotes(): Promise<Note[]>
  readNote(path: string): Promise<Note>
  writeNote(path: string, doc: NoteDoc): Promise<Note>
  deleteNote(path: string): Promise<void>
  search(query: string): Promise<SearchHit[]>
  detectMcpClients(): Promise<McpClient[]>
  /**
   * Subscribe to vault file changes (any writer — AI tools, the app, editors).
   * Returns an unsubscribe function.
   */
  onVaultChanged(handler: (event: VaultChangedEvent) => void): () => void
}

/** True when running inside the Tauri 2 webview, false in a plain browser. */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function createVaultClient(): VaultClient {
  return isTauri() ? new TauriVaultClient() : new HttpVaultClient()
}
