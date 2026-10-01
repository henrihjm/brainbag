// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import path from 'node:path'
import { describeError } from './errors.js'

/**
 * Locate the `bm` executable: `BRAINBAG_BM_PATH` override, then a PATH scan.
 * Returns null when absent — preflight turns that into a clear error.
 */
export async function findBm(env: NodeJS.ProcessEnv): Promise<string | null> {
  const override = env.BRAINBAG_BM_PATH
  if (override !== undefined && override.length > 0) {
    return (await isExecutable(override)) ? override : null
  }
  const dirs = (env.PATH ?? '').split(path.delimiter).filter((d) => d.length > 0)
  for (const dir of dirs) {
    const candidate = path.join(dir, 'bm')
    if (await isExecutable(candidate)) return candidate
  }
  return null
}

async function isExecutable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * Run `bm reindex --search` so bm's search index picks up directly-written
 * files. Rejects on non-zero exit; callers treat failure as non-fatal.
 */
export function runBmReindex(bmPath: string, env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(bmPath, ['reindex', '--search'], { env, stdio: 'ignore' })
    child.on('error', (cause) => reject(new Error(`bm reindex failed: ${describeError(cause)}`)))
    child.on('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`bm reindex --search exited with code ${code ?? 'signal'}`))
      }
    })
  })
}
