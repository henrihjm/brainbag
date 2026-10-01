// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.js'
import { listManifestFiles, readManifest } from '../src/manifest.js'
import { makeTestEnv, syntheticImporter, syntheticImporterDrafts, testDeps } from './helpers.js'

describe('runCli', () => {
  it('prints usage for help and the package version', async () => {
    const env = await makeTestEnv()
    let h = testDeps(env)
    expect(await runCli(['--help'], h.deps)).toBe(0)
    expect(h.stdout()).toContain('Usage:')
    expect(h.stdout()).toContain('brainbag-import import <source> <path>')
    h = testDeps(env)
    expect(await runCli(['--version'], h.deps)).toBe(0)
    expect(h.stdout()).toMatch(/^brainbag-import \d+\.\d+\.\d+/)
  })

  it('exits 2 with an actionable message for unknown commands and unregistered sources', async () => {
    const env = await makeTestEnv()
    let h = testDeps(env)
    expect(await runCli(['sync'], h.deps)).toBe(2)
    expect(h.stderr()).toContain("unknown command 'sync'")

    h = testDeps(env)
    expect(await runCli(['import', 'obsidian', 'vault'], h.deps)).toBe(2)
    expect(h.stderr()).toContain("no importer registered for source 'obsidian'")
    expect(h.stderr()).toContain('each lands in its own PR')
  })

  it('runs a dry-run end to end with zero store writes', async () => {
    const env = await makeTestEnv()
    const importer = syntheticImporter(syntheticImporterDrafts([{ rel: 'a.md', content: '# A' }]))
    const h = testDeps(env, { importers: { md: importer } })
    const code = await runCli(
      ['import', 'md', env.sourceDir, '--dry-run'],
      h.deps,
    )
    expect(code).toBe(0)
    expect(h.stdout()).toContain('Dry run — nothing was written.')
    expect(h.stdout()).toContain('Plan for md: 1 create, 0 update, 0 skipped')
    expect(h.stdout()).toContain('- a.md')
  })

  it('runs import and undo end to end through the CLI surface', async () => {
    const env = await makeTestEnv()
    const importer = syntheticImporter(
      syntheticImporterDrafts([
        { rel: 'chats/a.md', content: '# A' },
        { rel: 'notes/b.md', content: '# B' },
      ]),
    )
    let h = testDeps(env, { importers: { md: importer } })

    expect(await runCli(['import', 'md', env.sourceDir], h.deps)).toBe(0)
    expect(h.stdout()).toContain('created 2, updated 0, skipped 0')
    expect(h.stdout()).toContain(path.join(env.manifestsDir))
    expect(h.reindexCalls).toHaveLength(1)
    const first = await listManifestFiles(env.manifestsDir)
    expect(first).toHaveLength(1)
    const manifestFile = first[0] ?? ''
    const manifest = await readManifest(path.join(env.manifestsDir, manifestFile))
    expect(manifest.entries).toHaveLength(2)
    expect(manifest.undone).toBeUndefined()

    h = testDeps(env, { importers: { md: importer } })
    expect(await runCli(['undo', '--dry-run'], h.deps)).toBe(0)
    expect(h.stdout()).toContain('Dry run — nothing was written.')
    expect(h.stdout()).toContain('delete  chats/a.md')

    h = testDeps(env, { importers: { md: importer } })
    expect(await runCli(['undo'], h.deps)).toBe(0)
    expect(h.stdout()).toContain('Undone')
    expect(h.stdout()).toContain('deleted 2, restored 0')
    const consumed = await readManifest(path.join(env.manifestsDir, manifestFile))
    expect(consumed.undone).toBe(true)

    h = testDeps(env, { importers: { md: importer } })
    expect(await runCli(['undo'], h.deps)).toBe(1)
    expect(h.stderr()).toContain('already undone')
  })

  it('reports a reindex failure as a non-fatal warning', async () => {
    const env = await makeTestEnv()
    const importer = syntheticImporter(syntheticImporterDrafts([{ rel: 'a.md', content: '# A' }]))
    const h = testDeps(env, {
      importers: { md: importer },
      spawnReindex: async () => {
        throw new Error('reindex exploded')
      },
    })
    expect(await runCli(['import', 'md', env.sourceDir], h.deps)).toBe(0)
    expect(h.stderr()).toContain('non-fatal')
    expect(h.stderr()).toContain('reindex exploded')
  })
})
