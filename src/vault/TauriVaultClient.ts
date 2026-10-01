// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
  McpClient,
  Note,
  NoteDoc,
  SearchHit,
  VaultChangedEvent,
  VaultStatus,
} from './types'
import type { VaultClient } from './VaultClient'

/**
 * Tauri IPC implementation. Command names here are the contract the Rust core
 * implements: the spec's list (list_notes, read_note, write_note, delete_note,
 * search, detect_mcp_clients, event "vault-changed") plus vault_status and
 * pick_vault, which the no-vault state requires.
 */
export class TauriVaultClient implements VaultClient {
  vaultStatus(): Promise<VaultStatus> {
    return invoke<VaultStatus>('vault_status')
  }

  pickVault(path: string): Promise<VaultStatus> {
    return invoke<VaultStatus>('pick_vault', { path })
  }

  listNotes(): Promise<Note[]> {
    return invoke<Note[]>('list_notes')
  }

  readNote(path: string): Promise<Note> {
    return invoke<Note>('read_note', { path })
  }

  writeNote(path: string, doc: NoteDoc): Promise<Note> {
    return invoke<Note>('write_note', { path, doc })
  }

  deleteNote(path: string): Promise<void> {
    return invoke<void>('delete_note', { path })
  }

  search(query: string): Promise<SearchHit[]> {
    return invoke<SearchHit[]>('search', { query })
  }

  detectMcpClients(): Promise<McpClient[]> {
    return invoke<McpClient[]>('detect_mcp_clients')
  }

  onVaultChanged(handler: (event: VaultChangedEvent) => void): () => void {
    const unlisten = listen<VaultChangedEvent>('vault-changed', (event) => {
      handler(event.payload)
    })
    return () => {
      void unlisten.then((stop) => stop())
    }
  }
}
