// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ImportCliError } from './errors.js'
import type { ImportManifest, ManifestEntry } from './types.js'

const MANIFEST_ID_PATTERN = /^imp_[0-9]{8}T[0-9]{6}Z_[0-9a-f]{8}$/

export function isManifestId(id: string): boolean {
  return MANIFEST_ID_PATTERN.test(id)
}

/** `imp_<utcstamp>_<shorthash>` — utcstamp sorts chronologically, salt avoids collisions. */
export function makeManifestId(source: string, now: Date): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  const salt = randomBytes(4).toString('hex')
  const hash = createHash('sha256')
    .update(`${source}|${stamp}|${salt}`)
    .digest('hex')
    .slice(0, 8)
  return `imp_${stamp}_${hash}`
}

export async function writeManifest(
  manifestsDir: string,
  manifest: ImportManifest,
): Promise<string> {
  await mkdir(manifestsDir, { recursive: true })
  const file = path.join(manifestsDir, `${manifest.id}.json`)
  const tmp = `${file}.tmp-${randomBytes(4).toString('hex')}`
  await writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n', 'utf8')
  await rename(tmp, file)
  return file
}

export async function readManifest(file: string): Promise<ImportManifest> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      throw new ImportCliError(`no import manifest at ${file}`, 1)
    }
    throw new ImportCliError(`cannot read manifest ${file}`, 1, { cause })
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (cause) {
    throw new ImportCliError(`manifest is not valid JSON: ${file}`, 1, { cause })
  }
  if (!isManifestShape(parsed)) {
    throw new ImportCliError(`manifest file is malformed: ${file}`, 1)
  }
  return parsed
}

/** Manifest files sorted by name — the id's utcstamp makes that chronological. */
export async function listManifestFiles(dir: string): Promise<string[]> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException | null)?.code === 'ENOENT') return []
    throw cause
  }
  return names.filter((n) => n.endsWith('.json')).sort()
}

function isManifestShape(value: unknown): value is ImportManifest {
  if (typeof value !== 'object' || value === null) return false
  const m = value as Record<string, unknown>
  if (typeof m.id !== 'string' || typeof m.ranAt !== 'string' || typeof m.store !== 'string') {
    return false
  }
  if (!Array.isArray(m.entries) || !m.entries.every(isEntryShape)) return false
  if (m.undone !== undefined && typeof m.undone !== 'boolean') return false
  if (m.undoneAt !== undefined && typeof m.undoneAt !== 'string') return false
  return true
}

function isEntryShape(value: unknown): value is ManifestEntry {
  if (typeof value !== 'object' || value === null) return false
  const e = value as Record<string, unknown>
  if (typeof e.file !== 'string') return false
  if (e.action !== 'created' && e.action !== 'updated') return false
  if (e.previousChecksum !== null && typeof e.previousChecksum !== 'string') return false
  if (e.backup !== undefined && typeof e.backup !== 'string') return false
  return true
}
