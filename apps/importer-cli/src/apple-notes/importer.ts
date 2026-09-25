/**
 * Apple Notes importer (spec art_nax4Okr5 §Per-source behavior, row
 * "Apple Notes"). Parses a `NoteStore.sqlite` — either a copy handed in or the
 * live macOS Notes container — into one note per Apple note, placed in store
 * folders mirroring the Apple account/folder hierarchy.
 *
 * Platform gating (spec): the live container is readable only on macOS
 * (TCC-protected); any non-macOS invocation that targets the live path exits
 * with a clear "requires macOS" message *before* parsing. A copied
 * NoteStore.sqlite is parsed on any platform — that is what CI tests on Linux.
 */

import { copyFile, mkdtemp, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describeError, ImportCliError } from '../errors.js'
import { classifyTargets, executeNativePlan, type NoteDraft } from '../executor.js'
import type { Importer, ImportOptions, ImportPlan, ProgressSink, SourceRef } from '../types.js'
import { decodeNoteBody, type AppleNoteBody } from './proto.js'
import { noteToMarkdown, renderBody, sanitizeNoteFilename } from './markdown.js'
import { NoteStore } from './notestore.js'

/** Path fragment identifying the macOS Notes app container (case-insensitive). */
const LIVE_CONTAINER_FRAGMENT = 'group containers/group.com.apple.notes'

/** Apple's trash folder; notes in it are deletions in flight. */
const RECENTLY_DELETED_FOLDER = 'Recently Deleted'

export interface AppleNotesImporterOptions {
  /** Injectable for tests; defaults to process.platform. */
  platform?: NodeJS.Platform
  /** Where live-store snapshot copies are made; defaults to the OS temp dir. */
  tmpDir?: string
}

export function createAppleNotesImporter(options: AppleNotesImporterOptions = {}): Importer {
  const platform = options.platform ?? process.platform
  return {
    source: 'apple-notes',
    async plan(input: SourceRef, opts: ImportOptions): Promise<ImportPlan> {
      const store = await openParsedStore(input.path, opts, platform, options.tmpDir)
      try {
        const { drafts, skipped } = draftsFromStore(store, opts)
        const notes = await classifyTargets(opts.storePath, drafts, opts.overwrite)
        return { source: 'apple-notes', notes, skipped }
      } finally {
        store.close()
      }
    },
    async run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink) {
      return executeNativePlan(plan, opts, on)
    },
  }
}

/** Default instance used by the registry; the live gate follows process.platform. */
export const appleNotesImporter: Importer = createAppleNotesImporter()

/**
 * Resolve the input to a readable NoteStore.sqlite — gating the live macOS
 * container to macOS before anything is parsed — and return an open NoteStore.
 * Live stores are parsed from a snapshot copy so the Notes database is never
 * held open or mutated.
 */
async function openParsedStore(
  sourcePath: string,
  opts: ImportOptions,
  platform: NodeJS.Platform,
  tmpDir: string | undefined,
): Promise<NoteStore> {
  const { sqlitePath, live } = await resolveStorePath(sourcePath)
  if (live && platform !== 'darwin') {
    throw new ImportCliError(
      `importing the live Apple Notes store requires macOS: ${sqlitePath} is inside the macOS Notes app container, which is protected by macOS permissions (TCC)`,
      1,
      {
        hint:
          'run brainbag-import on your Mac with Full Disk Access granted to your terminal, or copy NoteStore.sqlite out of the container and pass the copy\'s path',
      },
    )
  }
  if (!live) return new NoteStore(sqlitePath)

  // macOS + live store: copy the db (and WAL sidecars) to a temp snapshot.
  const snapshotDir = await mkdtemp(path.join(tmpDir ?? os.tmpdir(), 'brainbag-apple-notes-'))
  const snapshot = path.join(snapshotDir, 'NoteStore.sqlite')
  try {
    await copyFile(sqlitePath, snapshot)
    for (const suffix of ['-wal', '-shm']) {
      try {
        await copyFile(sqlitePath + suffix, snapshot + suffix)
      } catch {
        // Sidecars are optional — the main file is a consistent checkpoint.
      }
    }
    return new NoteStore(snapshot)
  } catch (cause) {
    await rm(snapshotDir, { recursive: true, force: true })
    throw new ImportCliError(
      `cannot read the live Apple Notes store at ${sqlitePath}: ${describeError(cause)}`,
      1,
      {
        cause,
        hint:
          'grant Full Disk Access to your terminal app in System Settings, then retry; the Notes container is TCC-protected',
      },
    )
  }
}

/**
 * Classify the input path: the NoteStore.sqlite file itself (live when it sits
 * in the Notes container) or the container directory (live, resolving to its
 * NoteStore.sqlite). Anything else is an actionable error.
 */
async function resolveStorePath(sourcePath: string): Promise<{ sqlitePath: string; live: boolean }> {
  const info = await stat(sourcePath).catch(() => null)
  if (info === null) {
    throw new ImportCliError(
      `Apple Notes source not found: ${sourcePath}`,
      1,
      { hint: 'pass the path to a NoteStore.sqlite (a copy of it, or the macOS Notes container directory)' },
    )
  }
  if (info.isDirectory()) {
    const dirIsContainer = isLiveContainerDir(sourcePath)
    if (!dirIsContainer) {
      throw new ImportCliError(
        `${sourcePath} is not the Apple Notes container directory`,
        1,
        { hint: 'pass the path to a NoteStore.sqlite file, or the directory ~/Library/Group Containers/group.com.apple.notes on macOS' },
      )
    }
    const sqlitePath = path.join(sourcePath, 'NoteStore.sqlite')
    const sqliteInfo = await stat(sqlitePath).catch(() => null)
    if (sqliteInfo === null || !sqliteInfo.isFile()) {
      throw new ImportCliError(`no NoteStore.sqlite found in the Apple Notes container at ${sourcePath}`, 1)
    }
    return { sqlitePath, live: true }
  }
  return { sqlitePath: sourcePath, live: isLiveContainerDir(path.dirname(sourcePath)) }
}

function isLiveContainerDir(dir: string): boolean {
  return dir.toLowerCase().includes(LIVE_CONTAINER_FRAGMENT)
}

interface StoreContent {
  drafts: NoteDraft[]
  skipped: Array<{ sourceItem: string; reason: string }>
}

/**
 * Convert the database rows into note drafts (folder by Apple account/folder)
 * plus skipped items — locked notes, trashed notes, empty bodies, and
 * undecodable bodies are reported, never silently dropped.
 */
function draftsFromStore(store: NoteStore, opts: ImportOptions): StoreContent {
  const accounts = new Map<number, string>()
  for (const account of store.readAccounts()) accounts.set(account.pk, account.name)
  const folders = new Map<number, { title: string; accountPk: number | null; parentPk: number | null }>()
  for (const folder of store.readFolders()) {
    folders.set(folder.pk, { title: folder.title, accountPk: folder.accountPk, parentPk: folder.parentPk })
  }

  const skipped: Array<{ sourceItem: string; reason: string }> = []
  type PendingDraft = { folderPath: string; title: string; content: string; pk: number }
  const pending: PendingDraft[] = []

  for (const note of store.readNotes()) {
    const sourceItem = note.title ?? `note #${note.pk}`
    if (note.locked) {
      skipped.push({ sourceItem, reason: 'locked (password-protected) — unlock it in Notes.app and re-import' })
      continue
    }
    if (note.markedForDeletion) {
      skipped.push({ sourceItem, reason: 'marked for deletion in the Notes database' })
      continue
    }
    if (note.folderPk === null || !folders.has(note.folderPk)) {
      skipped.push({ sourceItem, reason: 'note has no resolvable folder in the Notes database' })
      continue
    }
    const folder = folders.get(note.folderPk)
    if (folder === undefined) {
      skipped.push({ sourceItem, reason: 'note has no resolvable folder in the Notes database' })
      continue
    }
    if (folder.title === RECENTLY_DELETED_FOLDER) {
      skipped.push({ sourceItem, reason: 'note is in the Recently Deleted folder' })
      continue
    }
    if (note.data === null) {
      skipped.push({ sourceItem, reason: 'note has no stored body' })
      continue
    }

    let body: AppleNoteBody
    try {
      body = decodeNoteBody(note.data)
    } catch (cause) {
      skipped.push({ sourceItem, reason: `unreadable note body: ${describeError(cause)}` })
      continue
    }

    const folderPath = folderPathFor(folder, folders, accounts, note.accountPk)
    const title = note.title ?? fallbackTitle(body) ?? 'Untitled'
    const content = noteToMarkdown(title, renderBody(body, title), {
      created: note.created,
      modified: note.modified,
    })
    pending.push({ folderPath, title, content, pk: note.pk })
  }

  // Deterministic dedupe: sort by target dir, title, then database pk, and
  // give same-named notes in one folder ` (2)`, ` (3)`… suffixes (Apple allows
  // same-title notes; the store is a filesystem, not a database of UUIDs).
  pending.sort(
    (a, b) => a.folderPath.localeCompare(b.folderPath) || a.title.localeCompare(b.title) || a.pk - b.pk,
  )
  const used = new Set<string>()
  const drafts: NoteDraft[] = []
  // --folder prefixes the whole account/folder hierarchy in the store.
  const folderPrefix = opts.folder !== undefined ? sanitizeNoteFilename(opts.folder) + '/' : ''
  for (const note of pending) {
    const notePrefix = `${folderPrefix}${note.folderPath.length > 0 ? note.folderPath + '/' : ''}`
    const base = sanitizeNoteFilename(note.title)
    let targetPath = `${notePrefix}${base}.md`
    let counter = 2
    while (used.has(targetPath.toLowerCase())) {
      targetPath = `${notePrefix}${base} (${counter}).md`
      counter += 1
    }
    used.add(targetPath.toLowerCase())
    drafts.push({ sourceItem: note.title, targetPath, content: note.content })
  }
  return { drafts, skipped }
}

/** Folder path for a note: `<account>/<parent folders…>/<folder>`, sanitized. */
function folderPathFor(
  folder: { title: string; accountPk: number | null; parentPk: number | null },
  folders: Map<number, { title: string; accountPk: number | null; parentPk: number | null }>,
  accounts: Map<number, string>,
  noteAccountPk: number | null,
): string {
  const segments: string[] = [folder.title]
  let current: { title: string; accountPk: number | null; parentPk: number | null } | undefined = folder
  const visited = new Set<number>()
  while (current !== undefined && current.parentPk !== null) {
    if (visited.has(current.parentPk)) break // defensive: corrupt parent chain
    visited.add(current.parentPk)
    const parent = folders.get(current.parentPk)
    if (parent === undefined) break
    segments.unshift(parent.title)
    current = parent
  }
  const accountPk = current?.accountPk ?? noteAccountPk
  const accountName = accountPk !== null ? accounts.get(accountPk) : undefined
  const root = accountName !== undefined ? [accountName] : []
  return [...root, ...segments].map((segment) => sanitizeNoteFilename(segment)).join('/')
}

/** Title fallback when the store row has none: the note's first line of text. */
function fallbackTitle(body: ReturnType<typeof decodeNoteBody>): string | null {
  const firstLine = body.text.split('\n', 1)[0]?.trim() ?? ''
  return firstLine.length > 0 ? firstLine : null
}
