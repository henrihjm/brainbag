// The contract between the mobile UI and the vault backend (mobile spec,
// art_grmEfFko). Same convention as the root app's src/vault: one seam, typed
// rejections, one type module. The shapes follow the spec's HTTP surface 1:1;
// the wiring PR maps them onto /api/*.

/** Vault-relative note path, e.g. "captures/focus-modes-drain-attention.md". */
export type NotePath = string

/** A note as listed in Browse — no body (spec: GET /api/notes). */
export interface NoteSummary {
  path: NotePath
  title: string
  /** ISO timestamp of the note's last modification. */
  modified: string
}

/** A note with its Markdown body (spec: GET /api/notes/{path}). */
export interface NoteContent {
  path: NotePath
  title: string
  markdown: string
  modified: string
}

/** A capture as typed on the phone (spec: POST /api/captures). */
export interface CaptureDraft {
  /** Client-generated UUID — makes a retried POST idempotent server-side. */
  id: string
  title: string
  text: string
  /** Vault folder to file the note under. Default "captures". */
  folder: string
}

/** The one success shape (spec: 200 after the server's atomic write). */
export interface CaptureResult {
  status: 'written'
  id: string
  file: NotePath
}

export interface SearchHit {
  path: NotePath
  title: string
  /** Relevance score from the supervised child's hybrid search. */
  score: number
}

export interface VaultStatus {
  /** Vault path the server writes into, e.g. "/Users/henri/basic-memory". */
  vaultPath: string
  /**
   * False = the supervised search child is down — the degraded state. Capture
   * and browse keep working; the UI shows the "search unavailable" banner and
   * never claims searchability (spec language rule).
   */
  searchAvailable: boolean
}

export type VaultErrorKind =
  | 'io'
  | 'not_implemented'
  | 'invalid_input'
  | 'unreachable'
  | 'parse'

/** Typed rejection reason for every VaultClient call (root-app convention). */
export class VaultError extends Error {
  readonly kind: VaultErrorKind

  constructor(kind: VaultErrorKind, message: string) {
    super(message)
    this.name = 'VaultError'
    this.kind = kind
  }
}
