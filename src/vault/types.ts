// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// The contract between the UI and the vault core (PT spec, art_rI2MexI2).
// Every UI feature reduces to one of these types; the core (Rust) and both
// adapter backends speak exactly this shape.

/** Vault-relative note path, e.g. "meetings/2026-09-24 standup.md". */
export type NotePath = string

/** A note as stored in the vault. */
export interface Note {
  /** Vault-relative path. */
  path: NotePath
  /** Frontmatter title → first H1 → filename. */
  title: string
  /** Frontmatter `tags`. */
  tags: string[]
  /** Markdown below the frontmatter. */
  body: string
  /** File mtime, epoch seconds. */
  updatedAt: number
}

/**
 * Editable shape sent on write. Only `tags` and `body` are owned by the app;
 * the core rebuilds the file with unknown frontmatter keys and key order
 * preserved (the YAML round-trip invariant).
 */
export interface NoteDoc {
  tags: string[]
  body: string
}

export interface SearchHit {
  path: NotePath
  title: string
  /** Excerpt around the first match, when the core reports one. */
  snippet?: string
}

export interface McpClient {
  /** Human-facing client name, e.g. "Claude Desktop". */
  name: string
  /** Absolute path of the config file that was inspected. */
  configPath: string
  /**
   * The app can only prove what a config file contains — never that a client
   * is running. "configured" = a basic-memory MCP entry was found.
   */
  status: 'configured' | 'not_detected' | 'config_unreadable'
  /** The MCP invocation command, when configured. */
  command?: string
}

export interface VaultStatus {
  /** Absolute vault path, or null when none is configured. */
  vaultPath: string | null
  exists: boolean
  noteCount: number
  /** Expanded default suggestion, e.g. "/Users/henri/basic-memory". */
  suggestedPath: string
}

/** Watcher event pushed from the core for any writer of the vault. */
export interface VaultChangedEvent {
  kind: 'created' | 'modified' | 'deleted'
  path: NotePath
  at: number
}

export type VaultErrorKind =
  | 'io'
  | 'not_implemented'
  | 'invalid_input'
  | 'unreachable'
  | 'parse'

/** Typed rejection reason for every VaultClient call. */
export class VaultError extends Error {
  readonly kind: VaultErrorKind

  constructor(kind: VaultErrorKind, message: string) {
    super(message)
    this.name = 'VaultError'
    this.kind = kind
  }
}
