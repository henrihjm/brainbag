// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { VaultError, type Note, type NoteDoc, type SearchHit, type VaultChangedEvent, type VaultStatus } from './types'
import type { VaultClient } from './VaultClient'

/**
 * In-memory VaultClient for tests and component development. Holds seeded
 * notes and emits change events through `emit` so watchers can be exercised
 * without a file system.
 */
export class MockVaultClient implements VaultClient {
  private notes: Note[]
  private vaultPath: string | null
  private readonly suggestedPath = '/Users/henri/basic-memory'
  private readonly changeHandlers = new Set<(event: VaultChangedEvent) => void>()

  constructor(notes: Note[] = [], vaultPath: string | null = '/Users/henri/basic-memory') {
    this.notes = notes
    this.vaultPath = vaultPath
  }

  vaultStatus(): Promise<VaultStatus> {
    return Promise.resolve({
      vaultPath: this.vaultPath,
      exists: this.vaultPath !== null,
      noteCount: this.notes.length,
      suggestedPath: this.suggestedPath,
    })
  }

  pickVault(path: string): Promise<VaultStatus> {
    if (path.trim() === '') {
      return Promise.reject(new VaultError('invalid_input', 'Vault path is empty.'))
    }
    // Mirrors the real contract: pickVault rejects anything that is not an
    // absolute folder path.
    if (!path.startsWith('/')) {
      return Promise.reject(new VaultError('invalid_input', `Not a folder: ${path}`))
    }
    this.vaultPath = path
    return this.vaultStatus()
  }

  listNotes(): Promise<Note[]> {
    return Promise.resolve(this.sortedNotes())
  }

  readNote(path: string): Promise<Note> {
    const note = this.notes.find((candidate) => candidate.path === path)
    if (!note) {
      return Promise.reject(new VaultError('io', `Note not found: ${path}`))
    }
    return Promise.resolve({ ...note })
  }

  writeNote(path: string, doc: NoteDoc): Promise<Note> {
    const existing = this.notes.find((candidate) => candidate.path === path)
    const updated: Note = {
      path,
      title: existing?.title ?? path,
      tags: [...doc.tags],
      body: doc.body,
      updatedAt: existing?.updatedAt ?? Math.floor(Date.now() / 1000),
    }
    this.notes = existing
      ? this.notes.map((candidate) => (candidate.path === path ? updated : candidate))
      : [...this.notes, updated]
    return Promise.resolve({ ...updated })
  }

  deleteNote(path: string): Promise<void> {
    this.notes = this.notes.filter((candidate) => candidate.path !== path)
    return Promise.resolve()
  }

  search(query: string): Promise<SearchHit[]> {
    const needle = query.toLowerCase()
    return Promise.resolve(
      this.notes
        .filter(
          (note) =>
            note.title.toLowerCase().includes(needle) ||
            note.body.toLowerCase().includes(needle) ||
            note.tags.some((tag) => tag.toLowerCase().includes(needle)),
        )
        .map((note) => ({ path: note.path, title: note.title })),
    )
  }

  detectMcpClients(): Promise<never[]> {
    return Promise.resolve([])
  }

  onVaultChanged(handler: (event: VaultChangedEvent) => void): () => void {
    this.changeHandlers.add(handler)
    return () => {
      this.changeHandlers.delete(handler)
    }
  }

  /** Test hook: fan a vault change out to subscribers. */
  emit(event: VaultChangedEvent): void {
    for (const handler of this.changeHandlers) {
      handler(event)
    }
  }

  private sortedNotes(): Note[] {
    return [...this.notes].sort((a, b) => b.updatedAt - a.updatedAt)
  }
}
