import { VaultError, type CaptureDraft, type CaptureResult, type NoteContent, type NotePath, type NoteSummary, type SearchHit, type VaultStatus } from './types'
import type { VaultClient } from './VaultClient'

/**
 * In-memory VaultClient for tests and component development — the mobile
 * counterpart of the root app's MockVaultClient. Holds seeded notes, files
 * captures into a `captures/`-style folder (slug + collision suffix, like the
 * spec's serve write path), and toggles the degraded search state through
 * setSearchAvailable so the banner can be exercised without a server.
 */
export class MockVaultClient implements VaultClient {
  private notes: NoteContent[]
  private readonly vaultPath: string
  private searchAvailable: boolean
  private nextSuffix = 2

  constructor(notes: NoteContent[] = [], vaultPath = '/Users/henri/basic-memory') {
    this.notes = [...notes]
    this.vaultPath = vaultPath
    this.searchAvailable = true
  }

  vaultStatus(): Promise<VaultStatus> {
    return Promise.resolve({ vaultPath: this.vaultPath, searchAvailable: this.searchAvailable })
  }

  capture(draft: CaptureDraft): Promise<CaptureResult> {
    if (draft.text.trim() === '') {
      return Promise.reject(new VaultError('invalid_input', 'Capture text is empty.'))
    }
    const folder = draft.folder.trim() === '' ? 'captures' : sanitizeFolder(draft.folder)
    if (folder === null) {
      return Promise.reject(new VaultError('invalid_input', `Unsafe folder: ${draft.folder}`))
    }
    const title = draft.title.trim() === '' ? 'Untitled note' : draft.title.trim()
    let path = `${folder}/${slugify(title)}.md`
    while (this.notes.some((note) => note.path === path)) {
      path = `${folder}/${slugify(title)}-${this.nextSuffix++}.md`
    }
    const note: NoteContent = {
      path,
      title,
      markdown: draft.text,
      modified: new Date().toISOString(),
    }
    this.notes = [...this.notes, note]
    return Promise.resolve({ status: 'written', id: draft.id, file: path })
  }

  listNotes(): Promise<NoteSummary[]> {
    return Promise.resolve(
      [...this.notes]
        .sort((a, b) => b.modified.localeCompare(a.modified))
        .map(({ path, title, modified }) => ({ path, title, modified })),
    )
  }

  readNote(path: NotePath): Promise<NoteContent> {
    const note = this.notes.find((candidate) => candidate.path === path)
    if (!note) {
      return Promise.reject(new VaultError('io', `Note not found: ${path}`))
    }
    return Promise.resolve({ ...note })
  }

  search(query: string): Promise<SearchHit[]> {
    if (!this.searchAvailable) {
      return Promise.reject(new VaultError('unreachable', 'Search is unavailable.'))
    }
    const needle = query.trim().toLowerCase()
    if (needle === '') {
      return Promise.resolve([])
    }
    return Promise.resolve(
      this.notes
        .map((note, index) => ({ note, score: 1 - index * 0.1 }))
        .filter(
          ({ note }) =>
            note.title.toLowerCase().includes(needle) ||
            note.markdown.toLowerCase().includes(needle),
        )
        .map(({ note, score }) => ({ path: note.path, title: note.title, score })),
    )
  }

  /** Test hook: flip the degraded state the banner and search read. */
  setSearchAvailable(available: boolean): void {
    this.searchAvailable = available
  }
}

/** Kebab-case slug, noun-like per AGENTS.md; the real slug belongs to serve. */
function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug === '' ? 'note' : slug
}

/** Null on path escapes ("..", absolute paths) — the spec's folder rule. */
function sanitizeFolder(folder: string): string | null {
  const parts = folder.split('/').filter((part) => part !== '')
  if (parts.some((part) => part === '..' || part === '.')) {
    return null
  }
  return parts.join('/')
}
