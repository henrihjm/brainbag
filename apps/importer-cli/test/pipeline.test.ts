// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ImportCliError } from '../src/errors.js'
import { listManifestFiles, readManifest } from '../src/manifest.js'
import { runImport } from '../src/pipeline.js'
import { snapshotStore } from '../src/store.js'
import { makeTestEnv, syntheticImporter, syntheticImporterDrafts, testDeps } from './helpers.js'
import type { Importer } from '../src/types.js'

function failingImporter(at: string): Importer {
  return {
    source: 'md',
    async plan() {
      throw new Error(`malformed input near ${at}`)
    },
    async run() {
      throw new Error('unreachable')
    },
  }
}

describe('runImport', () => {
  it('imports, records a manifest, and runs reindex once with the resolved bm', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const drafts = syntheticImporterDrafts([
      { rel: 'chats/a.md', content: '# A' },
      { rel: 'b.md', content: '# B' },
    ])
    const outcome = await runImport(
      syntheticImporter(drafts),
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(outcome.summary.created).toBe(2)
    expect(outcome.summary.reindex).toBe('ran')
    expect(h.reindexCalls).toEqual([{ bmPath: env.fakeBmPath, storePath: env.store }])
    const manifest = await readManifest(path.join(env.manifestsDir, `${outcome.manifest.id}.json`))
    expect(manifest.source).toBe('md')
    expect(manifest.store).toBe(env.store)
    expect(manifest.entries).toHaveLength(2)
  })

  it('fails preflight when the store directory does not exist', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, {
      env: { ...env.env, BRAINBAG_STORE: path.join(env.home, 'missing-store') },
    })
    await expect(
      runImport(
        syntheticImporter([]),
        { path: env.sourceDir },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/Basic Memory store not found/)
  })

  it('fails preflight when bm is not resolvable', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, { resolveBm: async () => null })
    await expect(
      runImport(
        syntheticImporter([]),
        { path: env.sourceDir },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/uv tool install basic-memory/)
  })

  it('never writes when the plan phase throws (malformed source)', async () => {
    const env = await makeTestEnv()
    const { writeFile } = await import('node:fs/promises')
    await writeFile(path.join(env.store, 'user-note.md'), 'user content', 'utf8')
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    await expect(
      runImport(
        failingImporter('conversations.json line 12'),
        { path: env.sourceDir },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/malformed input near conversations\.json line 12/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('records a partial manifest when execution fails mid-run', async () => {
    const env = await makeTestEnv()
    // blocker.md is a regular file; a note targeted inside it fails mid-run.
    const { writeFile } = await import('node:fs/promises')
    await writeFile(path.join(env.store, 'blocker.md'), 'a file, not a dir', 'utf8')
    const h = testDeps(env)
    const drafts = syntheticImporterDrafts([
      { rel: 'ok/ok.md', content: '# ok' },
      { rel: 'blocker.md/inside.md', content: '# bad' },
    ])
    await expect(
      runImport(
        syntheticImporter(drafts),
        { path: env.sourceDir },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(ImportCliError)
    const files = await listManifestFiles(env.manifestsDir)
    expect(files).toHaveLength(1)
    const manifest = await readManifest(path.join(env.manifestsDir, files[0] ?? ''))
    expect(manifest.entries).toEqual([
      { file: 'ok/ok.md', action: 'created', previousChecksum: null },
    ])
  })

  it('exits the dry-run branch with zero writes', async () => {
    const env = await makeTestEnv()
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    const outcome = await runImport(
      syntheticImporter(syntheticImporterDrafts([{ rel: 'a.md', content: '# A' }])),
      { path: env.sourceDir },
      { overwrite: false, dryRun: true },
      h.deps,
    )
    if (outcome.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(outcome.plan.notes[0]?.action).toBe('create')
    expect(await snapshotStore(env.store)).toEqual(before)
    expect(h.reindexCalls).toEqual([])
    expect(await listManifestFiles(env.manifestsDir)).toEqual([])
  })
})
