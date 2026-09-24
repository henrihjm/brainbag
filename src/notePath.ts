/**
 * Pure filename derivation for note creation (UI half of CRUD).
 *
 * basic-memory notes are plain `.md` files; the vault core validates that a
 * path stays inside the vault and carries the note extension. New notes are
 * created at the vault root — folder placement is a later concern.
 */

const NOTE_EXTENSION = '.md'

/** Path separators flatten to a dash; other filesystem-unsafe characters become spaces. */
const PATH_SEPARATORS = /[/\\]/g
const UNSAFE_CHARACTERS = /[*?:"<>|#[\]]/g

/**
 * Derive a vault-relative note path from a user-typed title.
 * Returns null when nothing usable remains (empty, dot-leading — the vault
 * collector skips dotfiles — or stripped to a bare extension).
 */
export function notePathFromTitle(title: string): string | null {
  const cleaned = title
    .replace(PATH_SEPARATORS, '-')
    .replace(UNSAFE_CHARACTERS, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned === '' || cleaned.startsWith('.') || cleaned.startsWith('-')) {
    return null
  }
  const base = cleaned.toLowerCase().endsWith(NOTE_EXTENSION)
    ? cleaned.slice(0, -NOTE_EXTENSION.length).trim()
    : cleaned
  return base === '' ? null : `${base}${NOTE_EXTENSION}`
}

/** True when a note with this exact path already exists in the list. */
export function isPathTaken(path: string, notes: ReadonlyArray<{ path: string }>): boolean {
  return notes.some((note) => note.path === path)
}
