// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findBm } from '../src/bm.js'

const bmPath = await findBm(process.env)

/**
 * Exercises the real bm binary the way the pipeline will (project add +
 * reindex) inside an isolated HOME. Skipped locally when bm is not installed;
 * CI installs basic-memory and sets the env var so no embedding model is
 * downloaded.
 */
describe.skipIf(bmPath === null)('bm smoke (real basic-memory on PATH)', () => {
  it('creates a project and reindexes an empty store', async () => {
    if (bmPath === null) throw new Error('unreachable')
    const home = await mkdtemp(path.join(tmpdir(), 'brainbag-bm-smoke-'))
    const store = path.join(home, 'store')
    await mkdir(store, { recursive: true })
    const env = {
      ...process.env,
      HOME: home,
      BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED: 'false',
    }
    const add = await spawnBm(bmPath, ['project', 'add', 'smoke', store, '--default'], env)
    expect(add.code).toBe(0)
    const reindex = await spawnBm(bmPath, ['reindex', '--search'], env)
    expect(reindex.code).toBe(0)
  }, 120_000)
})

function spawnBm(
  bm: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bm, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, stderr }))
  })
}
