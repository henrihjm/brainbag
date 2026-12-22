import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildZip } from './zip-writer.js'
import { createMdImporter } from '../src/importers/md.js'
import { runImport } from '../src/pipeline.js'
import { runUndo } from '../src/undo.js'
import { snapshotStore } from '../src/store.js'
import { ImportCliError } from '../src/errors.js'
import { makeTestEnv, testDeps } from './helpers.js'

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'md-vault')

async function fixture(name: string): Promise<Buffer> {
  return readFile(path.join(FIXTURES, name))
}

async function writeSourceZip(
  env: Awaited<ReturnType<typeof makeTestEnv>>,
  entries: Parameters<typeof buildZip>[0],
): Promise<string> {
  const { writeFile } = await import('node:fs/promises')
  const zipPath = path.join(env.sourceDir, 'vault.zip')
  await writeFile(zipPath, buildZip(entries))
  return zipPath
}

function importer(): ReturnType<typeof createMdImporter> {
  return createMdImporter()
}

describe('md importer — round trip', () => {
  it('imports every fixture note into store folders, preserving structure', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'has-frontmatter.md', data: await fixture('has-frontmatter.md') },
      { name: 'plain-h1.md', data: await fixture('plain-h1.md') },
      { name: 'untitled-no-h1.md', data: await fixture('untitled-no-h1.md') },
      { name: 'nested/deep/page.md', data: await fixture('nested/deep/page.md') },
    ])
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error(`expected imported, got ${outcome.kind}`)
    expect(outcome.summary.created).toBe(4)
    expect(outcome.summary.skipped).toBe(0)

    // Frontmatter file passes through: title, H1, and wikilinks intact.
    const welcome = await readFile(path.join(env.store, 'has-frontmatter.md'), 'utf8')
    expect(welcome).toContain('title: Vault Welcome')
    expect(welcome).toContain('# Vault Welcome')
    expect(welcome).toContain('[[Plain H1]]')

    // H1 fallback title (framework frontmatter quotes scalar values).
    const plain = await readFile(path.join(env.store, 'plain-h1.md'), 'utf8')
    expect(plain).toContain('title: "Plain H1"')
    expect(plain).toContain('type: "note"')

    // Filename fallback when there is no frontmatter and no H1.
    const untitled = await readFile(path.join(env.store, 'untitled-no-h1.md'), 'utf8')
    expect(untitled).toContain('title: "untitled-no-h1"')

    // Nested directories become store folders, original casing preserved.
    const nestedStat = await stat(path.join(env.store, 'nested', 'deep', 'page.md'))
    expect(nestedStat.isFile()).toBe(true)
    const nested = await readFile(path.join(env.store, 'nested', 'deep', 'page.md'), 'utf8')
    expect(nested).toContain('title: "Nested page"')
  })

  it('honors --folder as the store prefix', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [{ name: 'note.md', data: '# Hi' }])
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { folder: 'vault', overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported')
    const note = await readFile(path.join(env.store, 'vault', 'note.md'), 'utf8')
    // Title falls back to the first H1; the folder prefix lands in the path.
    expect(note).toContain('title: "Hi"')
  })
})

describe('md importer — skip policy', () => {
  it('skips dotdirs, __MACOSX, and non-md assets with reasons, importing the rest', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'keep.md', data: '# Keep' },
      { name: '.obsidian/app.json', data: '{}' },
      { name: '.trash/discarded.md', data: '# discarded' },
      { name: '__MACOSX/keep.md', data: 'junk' },
      { name: 'images/photo.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: 'not-a-note.txt', data: 'hello' },
    ])
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported')
    expect(outcome.summary.created).toBe(1)
    expect(outcome.summary.skipped).toBe(5)
    const plan = await importer().plan({ path: zipPath }, {
      folder: undefined,
      overwrite: false,
      storePath: env.store,
      sourcePath: zipPath,
      manifestId: 'imp_x',
      backupsDir: env.backupsDir,
    })
    const reasons = plan.skipped.map((s) => `${s.sourceItem}: ${s.reason}`)
    expect(reasons).toContain('.obsidian/app.json: hidden file (dot-prefixed path)')
    expect(reasons).toContain('__MACOSX/keep.md: macOS metadata (__MACOSX)')
    expect(reasons).toContain('images/photo.png: not a Markdown file (asset)')
  })
})

describe('md importer — validation before writes', () => {
  it('rejects non-UTF-8 entries with a clear error and zero writes', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'good.md', data: '# Good' },
      { name: 'bad.md', data: Buffer.from([0xff, 0xfe, 0xfd]) },
    ])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/bad\.md.*not valid UTF-8/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('rejects path-traversal entry names before any write', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [{ name: 'a/../../evil.md', data: '# Evil' }])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/path-traversal/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('enforces the entry-count cap with a clear error (zip-bomb guard)', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'a.md', data: '# A' },
      { name: 'b.md', data: '# B' },
      { name: 'c.md', data: '# C' },
    ])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(
        createMdImporter({ maxEntries: 2 }),
        { path: zipPath },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/3 entries.*cap/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('enforces the uncompressed-size cap before extracting anything', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const big = 'x'.repeat(1024)
    const zipPath = await writeSourceZip(env, [{ name: 'big.md', data: big, deflate: true }])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(
        createMdImporter({ maxUncompressedBytes: 512 }),
        { path: zipPath },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/over the .* cap/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('fails before any write when the source is not a zip', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const before = await snapshotStore(env.store)
    await expect(
      runImport(importer(), { path: env.sourceDir }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toBeInstanceOf(ImportCliError)
    expect(await snapshotStore(env.store)).toEqual(before)
  })
})

describe('md importer — dry run and undo', () => {
  it('dry-run reports creates and writes nothing', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [{ name: 'note.md', data: '# Note' }])
    const before = await snapshotStore(env.store)
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, dryRun: true },
      h.deps,
    )
    if (outcome.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(outcome.plan.notes.map((n) => n.action)).toEqual(['create'])
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('undo restores the store byte-for-byte after an import', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'created.md', data: '# Created' },
      { name: 'nested/sub.md', data: '# Sub' },
    ])
    await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    const undone = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    if (undone.kind !== 'undone') throw new Error(`expected undone, got ${undone.kind}`)
    // Both notes were created (not updated), so undo deletes them.
    expect(undone.deleted).toBe(2)
    expect((await snapshotStore(env.store)).size).toBe(0)
    // And a second undo refuses: the manifest is already consumed.
    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/already undone/)
  })
})
