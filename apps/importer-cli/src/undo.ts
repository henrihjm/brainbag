import path from 'node:path'
import { rm, rmdir } from 'node:fs/promises'
import { ImportCliError } from './errors.js'
import { resolveInsideStore } from './executor.js'
import { isDirectory, readFileBytesOrNull, writeFileAtomic } from './fsio.js'
import { isManifestId, listManifestFiles, readManifest, writeManifest } from './manifest.js'
import { backupsDir, manifestsDir, type HomeEnv } from './paths.js'
import type { ImportManifest, UndoPlanItem } from './types.js'

export interface UndoDeps extends HomeEnv {
  now: () => Date
}

export interface UndoRequest {
  importId?: string
  dryRun: boolean
}

export type UndoOutcome =
  | { kind: 'dry-run'; manifestId: string; items: UndoPlanItem[] }
  | { kind: 'undone'; manifestId: string; deleted: number; restored: number }

/**
 * Build the restore plan from a manifest: created files are deleted, updated
 * files are restored byte-for-byte from their pre-import backup. Undo only ever
 * touches files the import itself created or modified (spec §Undo).
 */
export function planUndo(manifest: ImportManifest): UndoPlanItem[] {
  return manifest.entries.map((entry) => ({
    file: entry.file,
    action: entry.action === 'created' ? 'delete' : 'restore',
    backup: entry.backup,
  }))
}

export async function runUndo(deps: UndoDeps, request: UndoRequest): Promise<UndoOutcome> {
  const manifest = await findManifest(deps, request.importId)
  if (manifest.undone === true) {
    throw new ImportCliError(`import ${manifest.id} was already undone — nothing to undo`, 1)
  }
  if (manifest.entries.length === 0) {
    throw new ImportCliError(
      `import ${manifest.id} recorded no file changes — nothing to undo`,
      1,
    )
  }
  const items = planUndo(manifest)
  if (request.dryRun) {
    return { kind: 'dry-run', manifestId: manifest.id, items }
  }

  if (!(await isDirectory(manifest.store))) {
    throw new ImportCliError(
      `store at ${manifest.store} no longer exists — refusing to restore into it`,
      1,
    )
  }

  // Validate every backup before mutating anything, so a half-applied undo can
  // never lose data.
  const backupBytes = new Map<string, Buffer>()
  for (const entry of manifest.entries) {
    if (entry.action !== 'updated') continue
    if (entry.backup === undefined) {
      throw new ImportCliError(`manifest entry for ${entry.file} has no backup path`)
    }
    const backupAbs = resolveInsideStore(backupsDir(deps), entry.backup)
    const bytes = await readFileBytesOrNull(backupAbs)
    if (bytes === null) {
      throw new ImportCliError(
        `backup for ${entry.file} is missing or unreadable: ${entry.backup}`,
        1,
      )
    }
    backupBytes.set(entry.file, bytes)
  }

  let deleted = 0
  let restored = 0
  for (const entry of manifest.entries) {
    const abs = resolveInsideStore(manifest.store, entry.file)
    if (entry.action === 'created') {
      if ((await readFileBytesOrNull(abs)) !== null) {
        await rm(abs)
        deleted += 1
        await pruneEmptyParents(manifest.store, path.dirname(abs))
      }
    } else {
      const bytes = backupBytes.get(entry.file)
      if (bytes === undefined) {
        // Unreachable: the validation loop collected every updated entry.
        throw new ImportCliError(`no validated backup for ${entry.file}`)
      }
      await writeFileAtomic(abs, bytes)
      restored += 1
    }
  }

  const consumed: ImportManifest = {
    ...manifest,
    undone: true,
    undoneAt: deps.now().toISOString(),
  }
  await writeManifest(manifestsDir(deps), consumed)
  return { kind: 'undone', manifestId: manifest.id, deleted, restored }
}

async function findManifest(deps: HomeEnv, importId: string | undefined): Promise<ImportManifest> {
  const dir = manifestsDir(deps)
  if (importId === undefined) {
    // Filename stamps are only second-precision, so back-to-back imports can
    // share one stamp: order by the manifest's recorded ranAt, breaking ties
    // by id for a stable pick.
    const files = await listManifestFiles(dir)
    const manifests = await Promise.all(files.map((f) => readManifest(path.join(dir, f))))
    const latest = manifests
      .sort((a, b) => (a.ranAt === b.ranAt ? (a.id < b.id ? -1 : 1) : a.ranAt < b.ranAt ? -1 : 1))
      .at(-1)
    if (latest === undefined) {
      throw new ImportCliError('no import manifests found — nothing to undo', 1, {
        hint: `manifests live in ${dir}`,
      })
    }
    return latest
  }
  if (!isManifestId(importId)) {
    throw new ImportCliError(
      `'${importId}' is not a manifest id (expected imp_<utcstamp>_<hash>)`,
      2,
    )
  }
  return readManifest(path.join(dir, `${importId}.json`))
}

/**
 * Best-effort removal of directories an undo emptied. `rmdir` refuses
 * non-empty dirs, so user data is never touched — it either deletes an
 * import-created empty folder or stops.
 */
async function pruneEmptyParents(storeRoot: string, startDir: string): Promise<void> {
  const root = path.resolve(storeRoot)
  let dir = startDir
  while (dir.startsWith(root + path.sep) && dir !== root) {
    try {
      await rmdir(dir)
    } catch {
      return // non-empty or already gone: stop pruning
    }
    dir = path.dirname(dir)
  }
}
