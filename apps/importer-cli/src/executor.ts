// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { sha256Hex } from './checksum.js'
import { describeError, ImportCliError, PartialImportError } from './errors.js'
import { readFileBytesOrNull, writeFileAtomic } from './fsio.js'
import type {
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ManifestEntry,
  PlannedNote,
  ProgressSink,
} from './types.js'

export interface NoteDraft {
  sourceItem: string
  targetPath: string
  content: string
}

/**
 * Resolve a store-relative target to an absolute path, refusing anything that
 * escapes the store — target paths are computed from untrusted source data.
 */
export function resolveInsideStore(storePath: string, relTarget: string): string {
  const storeRoot = path.resolve(storePath)
  if (relTarget.length === 0 || path.isAbsolute(relTarget)) {
    throw new ImportCliError(`note target must be a store-relative path, got '${relTarget}'`)
  }
  const abs = path.resolve(storeRoot, relTarget)
  if (abs === storeRoot || !abs.startsWith(storeRoot + path.sep)) {
    throw new ImportCliError(`note target escapes the store: '${relTarget}'`)
  }
  return abs
}

/**
 * Shared plan-phase classification for native importers: compare each draft
 * against the store and label it create / update / skip. No writes — the plan
 * phase must leave the store untouched.
 */
export async function classifyTargets(
  storePath: string,
  drafts: NoteDraft[],
  overwrite: boolean,
): Promise<PlannedNote[]> {
  const notes: PlannedNote[] = []
  for (const draft of drafts) {
    resolveInsideStore(storePath, draft.targetPath)
    const existing = await readFileBytesOrNull(path.resolve(storePath, draft.targetPath))
    if (existing === null) {
      notes.push({ ...draft, action: 'create' })
    } else if (overwrite) {
      notes.push({ ...draft, action: 'update' })
    } else {
      notes.push({
        sourceItem: draft.sourceItem,
        targetPath: draft.targetPath,
        action: 'skip',
        reason: 'note already exists (use --overwrite to update it)',
      })
    }
  }
  return notes
}

/**
 * Native execute phase: write Markdown straight into the store — no per-note
 * subprocess (spec locked decision 3). Existing files are rewritten only with
 * --overwrite, and their pre-import bytes are backed up to the state dir so
 * undo can restore them byte-for-byte. Entries are returned in write order and
 * recorded only after a note's write fully succeeds.
 */
export async function executeNativePlan(
  plan: ImportPlan,
  opts: ImportOptions,
  on: ProgressSink,
): Promise<ImportRunResult> {
  const actionable: Array<PlannedNote & { content: string }> = []
  for (const note of plan.notes) {
    if (note.action === 'skip') continue
    if (typeof note.content !== 'string') {
      throw new ImportCliError(
        `importer planned '${note.targetPath}' without content — native importers must supply exact Markdown bytes`,
      )
    }
    actionable.push({ ...note, content: note.content })
  }

  const entries: ManifestEntry[] = []
  let skipped = 0
  let done = 0
  const total = actionable.length
  let writing = ''
  try {
    for (const note of actionable) {
      writing = note.targetPath
      const abs = resolveInsideStore(opts.storePath, note.targetPath)
      const existing = await readFileBytesOrNull(abs)
      if (existing !== null && !opts.overwrite) {
        // Appeared between plan and run; policy still applies at write time.
        skipped += 1
        continue
      }
      const entry =
        existing === null
          ? await createNote(note, abs)
          : await updateNote(note, abs, existing, opts)
      entries.push(entry)
      done += 1
      on.note(done, total, note.targetPath)
    }
  } catch (cause) {
    throw new PartialImportError(
      `import failed after ${entries.length} file(s) were written; while writing '${writing}': ${describeError(cause)}`,
      entries,
      cause,
    )
  }
  return { entries, skipped }
}

async function createNote(
  note: PlannedNote & { content: string },
  abs: string,
): Promise<ManifestEntry> {
  await mkdir(path.dirname(abs), { recursive: true })
  await writeFileAtomic(abs, Buffer.from(note.content, 'utf8'))
  return { file: note.targetPath, action: 'created', previousChecksum: null }
}

async function updateNote(
  note: PlannedNote & { content: string },
  abs: string,
  existing: Buffer,
  opts: ImportOptions,
): Promise<ManifestEntry> {
  const backupRel = path.join(opts.manifestId, note.targetPath)
  const backupAbs = resolveInsideStore(opts.backupsDir, backupRel)
  await mkdir(path.dirname(backupAbs), { recursive: true })
  await writeFile(backupAbs, existing)
  await writeFileAtomic(abs, Buffer.from(note.content, 'utf8'))
  return {
    file: note.targetPath,
    action: 'updated',
    previousChecksum: sha256Hex(existing),
    backup: backupRel,
  }
}
