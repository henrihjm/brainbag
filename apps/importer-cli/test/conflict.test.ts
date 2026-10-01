// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runImport } from '../src/pipeline.js'
import {
  makeTestEnv,
  syntheticImporter,
  syntheticImporterDrafts,
  testDeps,
  writeStoreFile,
} from './helpers.js'

describe('conflict policy (skip+report default, --overwrite with backup)', () => {
  it('skips and reports a pre-existing note without --overwrite, leaving it untouched', async () => {
    const env = await makeTestEnv()
    await writeStoreFile(env.store, 'notes/keep.md', 'user content')
    const h = testDeps(env)
    const outcome = await runImport(
      syntheticImporter(
        syntheticImporterDrafts([
          { rel: 'notes/keep.md', content: 'import content' },
          { rel: 'fresh.md', content: '# fresh' },
        ]),
      ),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(await readFile(path.join(env.store, 'notes/keep.md'), 'utf8')).toBe('user content')
    expect(outcome.summary.created).toBe(1)
    expect(outcome.summary.skipped).toBeGreaterThanOrEqual(1)
    for (const entry of outcome.manifest.entries) {
      expect(entry.file).not.toBe('notes/keep.md')
    }
  })

  it('updates with --overwrite, keeps a restorable backup, and undo restores exactly', async () => {
    const env = await makeTestEnv()
    await writeStoreFile(env.store, 'notes/keep.md', 'user content')
    const h = testDeps(env)
    const outcome = await runImport(
      syntheticImporter(
        syntheticImporterDrafts([{ rel: 'notes/keep.md', content: 'import content' }]),
      ),
      { path: env.sourceDir },
      { overwrite: true, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(outcome.summary.updated).toBe(1)
    expect(await readFile(path.join(env.store, 'notes/keep.md'), 'utf8')).toBe('import content')

    const entry = outcome.manifest.entries.find((e) => e.file === 'notes/keep.md')
    expect(entry?.action).toBe('updated')
    expect(entry?.backup).toBeDefined()
    expect(await readFile(path.join(env.backupsDir, entry?.backup ?? ''), 'utf8')).toBe(
      'user content',
    )

    const { runUndo } = await import('../src/undo.js')
    await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    expect(await readFile(path.join(env.store, 'notes/keep.md'), 'utf8')).toBe('user content')
  })
})
