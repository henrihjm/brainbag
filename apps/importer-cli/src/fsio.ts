// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomBytes } from 'node:crypto'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'

/** Read a UTF-8 file, returning null when missing or unreadable (probe semantics). */
export async function readTextFileOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return null
  }
}

/**
 * Read raw bytes, returning null when the file cannot exist at that path —
 * ENOENT (missing) or ENOTDIR (a parent component is a regular file, so no
 * note can ever live there). Anything else — permission errors, EISDIR —
 * surfaces so real problems are never mistaken for "absent".
 */
export async function readFileBytesOrNull(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file)
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw cause
  }
}

export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

/**
 * Write bytes via temp file + rename so a crash can never leave a half-written
 * note in the user's store.
 */
export async function writeFileAtomic(abs: string, data: Uint8Array): Promise<void> {
  const tmp = `${abs}.brainbag-tmp-${randomBytes(4).toString('hex')}`
  await writeFile(tmp, data)
  await rename(tmp, abs)
}
