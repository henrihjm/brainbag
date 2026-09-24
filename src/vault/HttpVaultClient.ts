// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { VaultError, type McpClient, type Note, type NoteDoc, type SearchHit, type VaultChangedEvent, type VaultStatus } from './types'
import type { VaultClient } from './VaultClient'

/**
 * Plain-browser implementation: talks to the dev-server middleware that
 * vite.config.ts mounts under /api when running `npm run dev`. Same client
 * contract as the Tauri IPC adapter.
 *
 * The dev server is intentionally read-only in this milestone — write flows
 * land with the Rust core PR, whose frontmatter engine owns file mutation.
 * The write/delete/search/detect methods therefore reach the server and
 * surface its typed not_implemented response instead of being stubbed out.
 */
export class HttpVaultClient implements VaultClient {
  private readonly baseUrl: string

  constructor(baseUrl = '') {
    this.baseUrl = baseUrl
  }

  vaultStatus(): Promise<VaultStatus> {
    return this.request<VaultStatus>('/api/vault/status')
  }

  async pickVault(path: string): Promise<VaultStatus> {
    return this.request<VaultStatus>('/api/vault/pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    })
  }

  listNotes(): Promise<Note[]> {
    return this.request<Note[]>('/api/notes')
  }

  readNote(path: string): Promise<Note> {
    return this.request<Note>(`/api/note?path=${encodeURIComponent(path)}`)
  }

  writeNote(path: string, doc: NoteDoc): Promise<Note> {
    return this.request<Note>(`/api/note?path=${encodeURIComponent(path)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    })
  }

  async deleteNote(path: string): Promise<void> {
    await this.request<null>(`/api/note?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    })
  }

  search(query: string): Promise<SearchHit[]> {
    return this.request<SearchHit[]>(`/api/search?q=${encodeURIComponent(query)}`)
  }

  detectMcpClients(): Promise<McpClient[]> {
    return this.request<McpClient[]>('/api/mcp-clients')
  }

  /**
   * The dev server's SSE bridge for vault events lands with the activity-feed
   * PR; browser-mode shells in this milestone never receive events.
   */
  onVaultChanged(_handler: (event: VaultChangedEvent) => void): () => void {
    return () => undefined
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response
    try {
      response = await fetch(this.baseUrl + path, init)
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause)
      throw new VaultError('unreachable', `Vault dev server unreachable (${path}): ${reason}`)
    }
    if (!response.ok) {
      throw await toVaultError(response)
    }
    return (await response.json()) as T
  }
}

async function toVaultError(response: Response): Promise<VaultError> {
  let body: unknown = null
  try {
    body = await response.json()
  } catch {
    // Non-JSON error body — fall through to the status-text error below.
  }
  const kind = readKind(body)
  const message =
    (isErrorBody(body) && body.message) ||
    `Vault request failed: ${response.status} ${response.statusText}`
  return new VaultError(kind, message)
}

function isErrorBody(body: unknown): body is { kind?: string; message?: string } {
  return typeof body === 'object' && body !== null
}

function readKind(body: unknown): VaultError['kind'] {
  if (isErrorBody(body) && isVaultErrorKind(body.kind)) {
    return body.kind
  }
  return 'io'
}

function isVaultErrorKind(value: unknown): value is VaultError['kind'] {
  return (
    value === 'io' ||
    value === 'not_implemented' ||
    value === 'invalid_input' ||
    value === 'unreachable' ||
    value === 'parse'
  )
}
