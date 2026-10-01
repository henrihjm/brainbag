// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { listManifestFiles, readManifest, writeManifest } from '../src/manifest.js'
import { runImport } from '../src/pipeline.js'
import { snapshotStore } from '../src/store.js'
import { runUndo } from '../src/undo.js'
import {
  makeTestEnv,
  syntheticImporter,
  syntheticImporterDrafts,
  testDeps,
  writeStoreFile,
} from './helpers.js'

describe('runUndo', () => {
  it('restores the store byte-for-byte and consumes the manifest', async () => {
    const env = await makeTestEnv()
    await writeStoreFile(env.store, 'notes/keep.md', 'user content')
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    const outcome = await runImport(
      syntheticImporter(
        syntheticImporterDrafts([
          { rel: 'notes/keep.md', content: 'import content' },
          { rel: 'new/created.md', content: '# created' },
        ]),
      ),
      { path: env.sourceDir },
      { overwrite: true, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(await snapshotStore(env.store)).not.toEqual(before)

    const undone = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    if (undone.kind !== 'undone') throw new Error('expected undone outcome')
    expect(undone.deleted).toBe(1)
    expect(undone.restored).toBe(1)
    expect(await snapshotStore(env.store)).toEqual(before)

    const consumed = await readManifest(path.join(env.manifestsDir, `${undone.manifestId}.json`))
    expect(consumed.undone).toBe(true)
  })

  it('is an honest no-op on double undo', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'a.md', content: '# A' }])),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/already undone/)
  })

  it('prints a restore plan on --dry-run without consuming the manifest', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    await runImport(
      syntheticImporter(
        syntheticImporterDrafts([
          { rel: 'a.md', content: '# A' },
          { rel: 'sub/b.md', content: '# B' },
        ]),
      ),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    const before = await snapshotStore(env.store)
    const planned = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: true })
    if (planned.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(planned.items).toEqual([
      { file: 'a.md', action: 'delete', backup: undefined },
      { file: 'sub/b.md', action: 'delete', backup: undefined },
    ])
    expect(await snapshotStore(env.store)).toEqual(before)

    // Still undoable for real afterwards.
    const undone = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    if (undone.kind !== 'undone') throw new Error('expected undone outcome')
    expect(undone.deleted).toBe(2)
  })

  it('undoes a specific import id without touching newer imports', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const first = await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'first.md', content: '# one' }])),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (first.kind !== 'imported') throw new Error('expected imported outcome')
    await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'second.md', content: '# two' }])),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    const undone = await runUndo(
      { env: env.env, home: env.home, now: h.deps.now },
      { importId: first.manifest.id, dryRun: false },
    )
    if (undone.kind !== 'undone') throw new Error('expected undone outcome')
    const after = await snapshotStore(env.store)
    expect(after.get('second.md')).toBeDefined()
    expect(after.get('first.md')).toBeUndefined()
  })

  it('reports nothing to undo when no manifests exist', async () => {
    const env = await makeTestEnv()
    await expect(
      runUndo({ env: env.env, home: env.home, now: () => new Date() }, { dryRun: false }),
    ).rejects.toThrow(/no import manifests found/)
  })

  it('rejects malformed import ids with a usage error', async () => {
    const env = await makeTestEnv()
    await expect(
      runUndo(
        { env: env.env, home: env.home, now: () => new Date() },
        { importId: '../evil', dryRun: false },
      ),
    ).rejects.toThrow(expect.objectContaining({ exitCode: 2 }))
  })

  it('fails loudly when a backup file is missing, before mutating anything', async () => {
    const env = await makeTestEnv()
    await writeStoreFile(env.store, 'keep.md', 'user content')
    const h = testDeps(env)
    const outcome = await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'keep.md', content: 'import content' }])),
      { path: env.sourceDir },
      { overwrite: true, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    const { unlink, readFile } = await import('node:fs/promises')
    await unlink(path.join(env.backupsDir, outcome.manifest.entries[0]?.backup ?? ''))

    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/backup for keep\.md is missing/)

    // Nothing was mutated: the updated note still holds the imported content.
    expect(await readFile(path.join(env.store, 'keep.md'), 'utf8')).toBe('import content')
    expect(await listManifestFiles(env.manifestsDir)).toHaveLength(1)
  })

  it('rejects an unknown import id and a manifest with no entries', async () => {
    const env = await makeTestEnv()
    await writeManifest(env.manifestsDir, {
      id: 'imp_20260924T120000Z_1a2b3c4d',
      source: 'md',
      ranAt: '2026-09-24T12:00:00.000Z',
      store: env.store,
      entries: [],
    })
    await expect(
      runUndo(
        { env: env.env, home: env.home, now: () => new Date() },
        { importId: 'imp_20260924T130000Z_ffffffff', dryRun: false },
      ),
    ).rejects.toThrow(/no import manifest/)
    await expect(
      runUndo({ env: env.env, home: env.home, now: () => new Date() }, { dryRun: false }),
    ).rejects.toThrow(/recorded no file changes/)
  })

  it('refuses to restore into a missing store', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'a.md', content: '# A' }])),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    const { rm } = await import('node:fs/promises')
    await rm(env.store, { recursive: true, force: true })
    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/no longer exists/)
  })
})
