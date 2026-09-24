import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.js'
import { obsidianImporter } from '../src/importers/obsidian.js'
import { builtInImporters } from '../src/importers/registry.js'
import { listManifestFiles, readManifest } from '../src/manifest.js'
import { runImport } from '../src/pipeline.js'
import { snapshotStore } from '../src/store.js'
import { runUndo } from '../src/undo.js'
import { makeTestEnv, testDeps, writeStoreFile } from './helpers.js'

/** The committed fixture vault: 3 notes, wikilinks, .obsidian/, .trash/, an asset, a hidden file. */
const FIXTURE_VAULT = fileURLToPath(new URL('./fixtures/obsidian-vault', import.meta.url))

describe('obsidian importer — round-trip fidelity', () => {
  it('imports every fixture note with folders mapped and content verbatim', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')

    // Folder mapping: vault-relative paths become store-relative paths as-is.
    const storeNotes = ['Welcome.md', 'Projects/Ideas.md', 'Journal/2026-09-24.md']
    for (const rel of storeNotes) {
      const produced = await readFile(path.join(env.store, rel), 'utf8')
      const source = await readFile(path.join(FIXTURE_VAULT, rel), 'utf8')
      expect(produced, `${rel} must be a verbatim copy`).toBe(source)
    }

    // Frontmatter, H1, and wikilinks survive verbatim (asserted explicitly so a
    // failure names the divergent field, not just a byte diff).
    const welcome = await readFile(path.join(env.store, 'Welcome.md'), 'utf8')
    expect(welcome).toContain('title: Welcome')
    expect(welcome).toContain('- import-test')
    expect(welcome).toContain('# Welcome')
    expect(welcome).toContain('[[Projects/Ideas]]')
    expect(welcome).toContain('[[Projects/Ideas|idea notes]]')
    const ideas = await readFile(path.join(env.store, 'Projects/Ideas.md'), 'utf8')
    expect(ideas).toContain('[[Welcome]]')
    expect(ideas).toContain('[[Welcome#Welcome]]')

    expect(outcome.summary.created).toBe(3)
    expect(outcome.summary.reindex).toBe('ran')
    expect(h.reindexCalls).toEqual([{ bmPath: env.fakeBmPath, storePath: env.store }])

    const manifest = await readManifest(path.join(env.manifestsDir, `${outcome.manifest.id}.json`))
    expect(manifest.source).toBe('obsidian')
    expect(manifest.entries).toHaveLength(3)
    expect(manifest.entries.every((e) => e.action === 'created')).toBe(true)
  })

  it('skips .obsidian/, .trash/, hidden files, and non-md assets, reported with counts', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')

    // Nothing skipped ever lands in the store.
    const after = await snapshotStore(env.store)
    expect([...after.keys()]).toEqual(
      expect.arrayContaining(['Welcome.md', 'Projects/Ideas.md', 'Journal/2026-09-24.md']),
    )
    expect([...after.keys()].filter((f) => f.includes('.obsidian'))).toEqual([])
    expect([...after.keys()].filter((f) => f.includes('.trash'))).toEqual([])
    expect(after.has('attachments/diagram.png')).toBe(false)
    expect(after.has('.hidden-note.md')).toBe(false)

    // 4 skipped: .obsidian/, .trash/, attachments/diagram.png, .hidden-note.md.
    expect(outcome.summary.skipped).toBe(4)

    // The plan names each skip with its reason (probe the plan — no writes).
    const plan = await obsidianImporter.plan(
      { path: FIXTURE_VAULT },
      {
        overwrite: false,
        storePath: env.store,
        sourcePath: FIXTURE_VAULT,
        manifestId: 'probe',
        backupsDir: env.backupsDir,
      },
    )
    const skippedByItem = new Map(plan.skipped.map((s) => [s.sourceItem, s.reason]))
    expect(skippedByItem.get('.obsidian/')).toMatch(/Obsidian config directory/)
    expect(skippedByItem.get('.trash/')).toMatch(/Obsidian trash/)
    expect(skippedByItem.get('attachments/diagram.png')).toMatch(/non-Markdown asset/)
    expect(skippedByItem.get('.hidden-note.md')).toMatch(/hidden file/)
  })
})

describe('obsidian importer — dry-run, undo, conflicts', () => {
  it('dry-run prints a plan and writes nothing', async () => {
    const env = await makeTestEnv()
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: true },
      h.deps,
    )
    if (outcome.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(outcome.plan.notes.filter((n) => n.action === 'create')).toHaveLength(3)
    expect(await snapshotStore(env.store)).toEqual(before)
    expect(h.reindexCalls).toEqual([])
    expect(await listManifestFiles(env.manifestsDir)).toEqual([])
  })

  it('undo restores the store byte-for-byte, and a second undo is an honest no-op', async () => {
    const env = await makeTestEnv()
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect((await snapshotStore(env.store)).size).toBe(3)

    await runUndo(
      { env: h.deps.env, home: h.deps.home, now: h.deps.now },
      { importId: outcome.manifest.id, dryRun: false },
    )
    expect(await snapshotStore(env.store)).toEqual(before)

    await expect(
      runUndo(
        { env: h.deps.env, home: h.deps.home, now: h.deps.now },
        { importId: outcome.manifest.id, dryRun: false },
      ),
    ).rejects.toThrow(/already undone/)
  })

  it('skips a pre-existing note by default, and --overwrite backs it up for undo', async () => {
    const env = await makeTestEnv()
    const userContent = '# User edited this note by hand'
    await writeStoreFile(env.store, 'Welcome.md', userContent)
    const h = testDeps(env)

    const first = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (first.kind !== 'imported') throw new Error('expected imported outcome')
    expect(first.summary.created).toBe(2)
    expect(first.manifest.entries.find((e) => e.file === 'Welcome.md')).toBeUndefined()
    expect(await readFile(path.join(env.store, 'Welcome.md'), 'utf8')).toBe(userContent)

    const second = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: true, dryRun: false },
      testDeps(env).deps,
    )
    if (second.kind !== 'imported') throw new Error('expected imported outcome')
    const updated = second.manifest.entries.find((e) => e.file === 'Welcome.md')
    expect(updated?.action).toBe('updated')
    expect(updated?.backup).toBeDefined()
    const welcome = await readFile(path.join(env.store, 'Welcome.md'), 'utf8')
    expect(welcome).toContain('# Welcome')

    await runUndo(
      { env: h.deps.env, home: h.deps.home, now: h.deps.now },
      { importId: second.manifest.id, dryRun: false },
    )
    expect(await readFile(path.join(env.store, 'Welcome.md'), 'utf8')).toBe(userContent)
    // Ideas/Journal already existed when the overwrite run happened (the first
    // import created them), so that run recorded them as updates — undo
    // restores them to their pre-second-import bytes, the fixture content.
    const after = await snapshotStore(env.store)
    expect(
      await readFile(path.join(env.store, 'Projects/Ideas.md'), 'utf8'),
    ).toBe(await readFile(path.join(FIXTURE_VAULT, 'Projects/Ideas.md'), 'utf8'))
    expect(
      await readFile(path.join(env.store, 'Journal/2026-09-24.md'), 'utf8'),
    ).toBe(await readFile(path.join(FIXTURE_VAULT, 'Journal/2026-09-24.md'), 'utf8'))
    expect(after.size).toBe(3)
  })

  it('nests the whole vault under --folder', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: FIXTURE_VAULT },
      { overwrite: false, dryRun: false, folder: 'Obsidian' },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    const after = await snapshotStore(env.store)
    expect(after.has('Obsidian/Welcome.md')).toBe(true)
    expect(after.has('Obsidian/Projects/Ideas.md')).toBe(true)
    expect(after.has('Obsidian/Journal/2026-09-24.md')).toBe(true)
  })
})

describe('obsidian importer — failure modes', () => {
  it('rejects a missing or non-directory vault before any write', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    await expect(
      runImport(
        obsidianImporter,
        { path: path.join(env.home, 'no-such-vault') },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/Obsidian vault not found/)

    // A file is not a vault either.
    const aFile = path.join(env.home, 'not-a-vault.md')
    await writeFile(aFile, '# not a vault', 'utf8')
    await expect(
      runImport(obsidianImporter, { path: aFile }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/Obsidian vault not found/)
  })

  it('fails the plan phase naming a non-UTF-8 note, leaving the store untouched', async () => {
    const env = await makeTestEnv()
    const vault = await mkdtemp(path.join(tmpdir(), 'brainbag-obsidian-badutf8-'))
    await writeFile(path.join(vault, 'good.md'), '# fine', 'utf8')
    await writeFile(path.join(vault, 'bad.md'), Buffer.from([0xff, 0xfe, 0xfd, 0x00]))
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    await expect(
      runImport(obsidianImporter, { path: vault }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/bad\.md.*not valid UTF-8/s)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('reports an empty vault as a successful nothing-to-do run', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: env.sourceDir },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(outcome.summary.created).toBe(0)
    expect(outcome.summary.reindex).toBe('skipped-no-writes')
  })

  it('skips symlinks instead of following them', async () => {
    const env = await makeTestEnv()
    const vault = await mkdtemp(path.join(tmpdir(), 'brainbag-obsidian-symlink-'))
    const outside = path.join(env.home, 'outside.md')
    await writeFile(outside, '# outside the vault', 'utf8')
    await symlink(outside, path.join(vault, 'linked.md'))
    const h = testDeps(env)
    const outcome = await runImport(
      obsidianImporter,
      { path: vault },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(outcome.summary.created).toBe(0)
    expect(outcome.summary.skipped).toBe(1)
    expect((await snapshotStore(env.store)).size).toBe(0)
  })
})

describe('obsidian importer — registry and CLI surface', () => {
  it('is registered under source id obsidian', () => {
    expect(builtInImporters.obsidian).toBe(obsidianImporter)
    expect(obsidianImporter.source).toBe('obsidian')
  })

  it('runs a CLI dry-run end to end through the real registry', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, { importers: builtInImporters })
    const code = await runCli(['import', 'obsidian', FIXTURE_VAULT, '--dry-run'], h.deps)
    expect(code).toBe(0)
    expect(h.stdout()).toContain('Plan for obsidian: 3 create, 0 update, 4 skipped')
  })

  it('exits 1 with the vault hint for a bad path via the CLI', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, { importers: builtInImporters })
    const code = await runCli(['import', 'obsidian', path.join(env.home, 'nope')], h.deps)
    expect(code).toBe(1)
    expect(h.stderr()).toContain('Obsidian vault not found')
    expect(h.stderr()).toContain('vault root')
  })
})
