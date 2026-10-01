// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { sha256Hex } from './checksum.js'

/** Map of store-relative file path → sha256 of its bytes. */
export type StoreSnapshot = Map<string, string>

/**
 * Snapshot every regular file in the store (recursively, sorted by path).
 * Used to prove zero-write dry-runs and byte-equality of undo.
 */
export async function snapshotStore(storePath: string): Promise<StoreSnapshot> {
  const files: StoreSnapshot = new Map()
  await walk(storePath, '', files)
  return files
}

async function walk(absDir: string, relPrefix: string, files: StoreSnapshot): Promise<void> {
  const entries = await readdir(absDir, { withFileTypes: true })
  for (const entry of entries) {
    const rel = relPrefix === '' ? entry.name : `${relPrefix}/${entry.name}`
    const abs = path.join(absDir, entry.name)
    if (entry.isDirectory()) {
      await walk(abs, rel, files)
    } else if (entry.isFile()) {
      files.set(rel, sha256Hex(await readFile(abs)))
    }
  }
}
