// Provenance: copied from src/vault/types.ts (desktop app toolchain) per the
// spec's type-sharing decision — bot/ carries a copy with this comment in v1;
// promote to a shared package if a third consumer appears. These types are the
// wire contract served by bot/src/api and consumed by src/vault/HttpVaultClient.ts
// on the client side. Keep field names and shapes byte-identical to the source.

/** Vault-relative note path, e.g. "meetings/2026-09-24 standup.md". */
export type NotePath = string;

/** A note as stored in the vault. */
export interface Note {
  /** Vault-relative path. */
  path: NotePath;
  /** Frontmatter title → first H1 → filename. */
  title: string;
  /** Frontmatter `tags`. */
  tags: string[];
  /** Markdown below the frontmatter. */
  body: string;
  /** File mtime, epoch seconds. */
  updatedAt: number;
}

/**
 * Editable shape sent on write. Only `tags` and `body` are owned by the app;
 * the core rebuilds the file with unknown frontmatter keys and key order
 * preserved (the YAML round-trip invariant).
 */
export interface NoteDoc {
  tags: string[];
  body: string;
}

export interface SearchHit {
  path: NotePath;
  title: string;
  /** Excerpt around the first match, when the core reports one. */
  snippet?: string;
}

export interface VaultStatus {
  /** Absolute vault path, or null when none is configured. */
  vaultPath: string | null;
  exists: boolean;
  noteCount: number;
  /** Expanded default suggestion, e.g. "/Users/henri/basic-memory". */
  suggestedPath: string;
}

export type VaultErrorKind =
  'io' | 'not_implemented' | 'invalid_input' | 'unreachable' | 'parse';

/** Typed rejection reason for every VaultClient call. */
export class VaultError extends Error {
  readonly kind: VaultErrorKind;

  constructor(kind: VaultErrorKind, message: string) {
    super(message);
    this.name = 'VaultError';
    this.kind = kind;
  }
}
