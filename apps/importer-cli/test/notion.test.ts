import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/cli.js'
import { listManifestFiles, readManifest } from '../src/manifest.js'
import { cleanPageName, notionImporter, stripNotionIdSuffix } from '../src/notion.js'
import { builtInImporters } from '../src/registry.js'
import { snapshotStore } from '../src/store.js'
import { makeTestEnv, nowSequence, testDeps, type TestEnv } from './helpers.js'
import type { ImportOptions } from '../src/types.js'

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'notion')
const EXPORT_ZIP = path.join(FIXTURES, 'notion-export.zip')
const DOUBLE_WRAPPED_ZIP = path.join(FIXTURES, 'double-wrapped.zip')
const FACTORING_SOURCE = path.join(FIXTURES, 'export', 'Factoring c3abd99c1aa846fda6770b32e35c5c8a.md')

/** Expected targets for the committed notion-export.zip fixture. */
const EXPECTED_TARGETS = [
  'Factoring.md',
  'Roadmap.md',
  'Research/Weekly sync.md',
  'Research/Projects/Alpha.md',
].sort()

function planOptions(env: TestEnv, zipPath: string, overrides: Partial<ImportOptions> = {}): ImportOptions {
  return {
    overwrite: false,
    storePath: env.store,
    sourcePath: zipPath,
    manifestId: 'imp_20260924T120000Z_deadbeef',
    backupsDir: env.backupsDir,
    ...overrides,
  }
}

function pageBytes(title: string): Uint8Array {
  return new TextEncoder().encode(`# ${title}\n`)
}

describe('stripNotionIdSuffix', () => {
  it('strips a space + 32 lowercase hex id suffix', () => {
    expect(stripNotionIdSuffix('Factoring c3abd99c1aa846fda6770b32e35c5c8a')).toBe('Factoring')
  })

  it('leaves titles without a Notion id suffix alone', () => {
    expect(stripNotionIdSuffix('Meeting 2024 planning')).toBe('Meeting 2024 planning')
    // 31 hex digits is not an id
    expect(stripNotionIdSuffix('Page 1234567890123456789012345678901')).toBe(
      'Page 1234567890123456789012345678901',
    )
    // uppercase hex is not a Notion id
    expect(stripNotionIdSuffix('Page C3ABD99C1AA846FDA6770B32E35C5C8A')).toBe(
      'Page C3ABD99C1AA846FDA6770B32E35C5C8A',
    )
    // suffix-like text not at the end stays
    expect(stripNotionIdSuffix('Factoring c3abd99c1aa846fda6770b32e35c5c8a notes')).toBe(
      'Factoring c3abd99c1aa846fda6770b32e35c5c8a notes',
    )
  })
})

describe('cleanPageName', () => {
  it('strips ids from every folder segment and the file name', () => {
    expect(
      cleanPageName(
        'Research c1a2d3e4f5a6b7c8d9e0f1a2b3c4d5e6/Weekly sync 01a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6.md',
      ),
    ).toEqual({
      ok: true,
      cleaned: { dirs: ['Research'], title: 'Weekly sync' },
    })
  })

  it('tolerates backslash separators and refuses traversal segments', () => {
    expect(
      cleanPageName('Projects a1b2c3d4e5f60718293a4b5c6d7e8f90\\Alpha 9f8e7d6c5b4a39281706f5e4d3c2b1a0.md'),
    ).toEqual({
      ok: true,
      cleaned: { dirs: ['Projects'], title: 'Alpha' },
    })
    expect(cleanPageName('../escape.md').ok).toBe(false)
    expect(cleanPageName('Projects c1a2d3e4f5a6b7c8d9e0f1a2b3c4d5e6/../escape.md').ok).toBe(false)
  })
})

describe('notionImporter.plan', () => {
  it('plans stripped, folder-mapped creates and reports the CSV from the committed fixture', async () => {
    const env = await makeTestEnv()
    const plan = await notionImporter.plan({ path: EXPORT_ZIP }, planOptions(env, EXPORT_ZIP))
    expect(plan.source).toBe('notion')
    expect(plan.notes.map((n) => n.targetPath).sort()).toEqual(EXPECTED_TARGETS)
    expect(plan.notes.every((n) => n.action === 'create')).toBe(true)
    // The page body is preserved verbatim behind generated frontmatter.
    const factoring = plan.notes.find((n) => n.targetPath === 'Factoring.md')
    const body = await readFile(FACTORING_SOURCE, 'utf8')
    expect(factoring?.content).toBe(`---\ntitle: "Factoring"\ntype: note\n---\n\n${body}`)
    // The database CSV is skipped and reported.
    expect(plan.skipped).toHaveLength(1)
    expect(plan.skipped[0]?.sourceItem).toContain('Tasks 1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d_all.csv')
    expect(plan.skipped[0]?.reason).toMatch(/CSV/)
  })

  it('maps targets under --folder when given', async () => {
    const env = await makeTestEnv()
    const plan = await notionImporter.plan(
      { path: EXPORT_ZIP },
      planOptions(env, EXPORT_ZIP, { folder: 'Notion' }),
    )
    expect(plan.notes.map((n) => n.targetPath).sort()).toEqual(
      EXPECTED_TARGETS.map((t) => `Notion/${t}`),
    )
  })

  it('unwraps the double-wrapped fixture into the same plan', async () => {
    const env = await makeTestEnv()
    const direct = await notionImporter.plan({ path: EXPORT_ZIP }, planOptions(env, EXPORT_ZIP))
    const wrapped = await notionImporter.plan(
      { path: DOUBLE_WRAPPED_ZIP },
      planOptions(env, DOUBLE_WRAPPED_ZIP),
    )
    expect(wrapped.notes.map((n) => n.targetPath).sort()).toEqual(EXPECTED_TARGETS)
    expect(wrapped.notes.map((n) => n.targetPath).sort()).toEqual(
      direct.notes.map((n) => n.targetPath).sort(),
    )
    expect(wrapped.skipped).toHaveLength(1)
  })

  it('unions Part-N.zip members and dedupes collisions across parts', async () => {
    const env = await makeTestEnv()
    const ID_A = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1'
    const ID_B = 'b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4b4'
    const ID_C = 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3'
    const zipPath = path.join(env.sourceDir, 'split-export.zip')
    await writeFile(
      zipPath,
      zipSync({
        'Part-1.zip': zipSync({ [`Tasks ${ID_A}.md`]: pageBytes('Tasks') }),
        'Part-2.zip': zipSync({
          [`Notes ${ID_B}.md`]: pageBytes('Notes'),
          [`Tasks ${ID_C}.md`]: pageBytes('Tasks'),
        }),
      }),
    )
    const plan = await notionImporter.plan({ path: zipPath }, planOptions(env, zipPath))
    expect(plan.notes.map((n) => n.targetPath).sort()).toEqual([
      'Notes.md',
      'Tasks (1).md',
      'Tasks.md',
    ])
  })

  it('disambiguates same-titled pages within one folder', async () => {
    const env = await makeTestEnv()
    const zipPath = path.join(env.sourceDir, 'collide.zip')
    await writeFile(
      zipPath,
      zipSync({
        'Dupe a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1.md': pageBytes('Dupe'),
        'Dupe b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2.md': pageBytes('Dupe'),
      }),
    )
    const plan = await notionImporter.plan({ path: zipPath }, planOptions(env, zipPath))
    expect(plan.notes.map((n) => n.targetPath).sort()).toEqual(['Dupe (1).md', 'Dupe.md'])
  })

  it('fails naming the inner archive when a wrapped export is corrupt', async () => {
    const env = await makeTestEnv()
    const zipPath = path.join(env.sourceDir, 'corrupt-inner.zip')
    await writeFile(zipPath, zipSync({ 'Export-broken.zip': new Uint8Array([1, 2, 3, 4]) }))
    await expect(
      notionImporter.plan({ path: zipPath }, planOptions(env, zipPath)),
    ).rejects.toThrow(/inner archive 'Export-broken\.zip'.*not a readable zip archive/)
  })

  it('fails on input that is not a zip archive', async () => {
    const env = await makeTestEnv()
    const zipPath = path.join(env.sourceDir, 'not-a-zip.zip')
    await writeFile(zipPath, 'hello, not a zip')
    await expect(
      notionImporter.plan({ path: zipPath }, planOptions(env, zipPath)),
    ).rejects.toThrow(/not a readable zip archive/)
  })

  it('fails naming the page when a page is not valid UTF-8', async () => {
    const env = await makeTestEnv()
    const zipPath = path.join(env.sourceDir, 'bad-encoding.zip')
    await writeFile(
      zipPath,
      zipSync({ 'Page a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1.md': new Uint8Array([0xff, 0xfe, 0xfd]) }),
    )
    await expect(
      notionImporter.plan({ path: zipPath }, planOptions(env, zipPath)),
    ).rejects.toThrow(/not valid UTF-8/)
  })

  it('reports macOS zip noise and unsafe paths as skipped instead of importing them', async () => {
    const env = await makeTestEnv()
    const zipPath = path.join(env.sourceDir, 'noisy.zip')
    await writeFile(
      zipPath,
      zipSync({
        'Clean a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1.md': pageBytes('Clean'),
        '__MACOSX/._Clean a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1.md': new Uint8Array([0, 1, 2]),
        '../evil.md': pageBytes('evil'),
      }),
    )
    const plan = await notionImporter.plan({ path: zipPath }, planOptions(env, zipPath))
    expect(plan.notes.map((n) => n.targetPath)).toEqual(['Clean.md'])
    expect(plan.skipped.map((s) => s.sourceItem).sort()).toEqual([
      '../evil.md',
      '__MACOSX/._Clean a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1.md',
    ])
  })
})

describe('notion import through the CLI', () => {
  it('dry-run prints the plan and writes nothing', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, { importers: builtInImporters })
    const before = await snapshotStore(env.store)
    const code = await runCli(['import', 'notion', EXPORT_ZIP, '--dry-run'], h.deps)
    expect(code).toBe(0)
    expect(h.stdout()).toMatch(/Plan for notion: 4 create, 0 update, 1 skipped/)
    expect(h.stdout()).toContain('Research/Projects/Alpha.md')
    expect(h.stdout()).toMatch(/CSV file — Notion database exports are not imported/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('imports the fixture, records a notion manifest, and runs reindex', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env, { importers: builtInImporters })
    const code = await runCli(['import', 'notion', EXPORT_ZIP], h.deps)
    expect(code).toBe(0)
    expect(h.stdout()).toContain('Imported from notion: created 4, updated 0, skipped 1')
    const factoring = await readFile(path.join(env.store, 'Factoring.md'), 'utf8')
    expect(factoring).toContain('# Factoring')
    const weekly = await readFile(path.join(env.store, 'Research', 'Weekly sync.md'), 'utf8')
    expect(weekly).toContain('- Discussed the migration cliff')
    expect(h.reindexCalls).toEqual([{ bmPath: env.fakeBmPath, storePath: env.store }])
    const files = await listManifestFiles(env.manifestsDir)
    expect(files).toHaveLength(1)
    const manifest = await readManifest(path.join(env.manifestsDir, files[0] ?? ''))
    expect(manifest.source).toBe('notion')
    expect(manifest.entries).toHaveLength(4)
    expect(manifest.entries.every((e) => e.action === 'created' && e.previousChecksum === null)).toBe(
      true,
    )
  })
})

describe('notion conflict policy + undo', () => {
  it('skips an existing note without --overwrite, updates it with --overwrite, and undo restores exactly', async () => {
    const env = await makeTestEnv()
    const userNote = 'user edits — must survive every import'
    await writeFile(path.join(env.store, 'Factoring.md'), userNote, 'utf8')
    const before = await snapshotStore(env.store)

    // First import: the pre-existing note is skipped and reported.
    const h = testDeps(env, { importers: builtInImporters })
    expect(await runCli(['import', 'notion', EXPORT_ZIP], h.deps)).toBe(0)
    expect(h.stdout()).toContain('created 3, updated 0, skipped 2')
    expect(await readFile(path.join(env.store, 'Factoring.md'), 'utf8')).toBe(userNote)

    // Undo of that import deletes exactly the 3 files it created.
    expect(await runCli(['undo', '--dry-run'], h.deps)).toBe(0)
    expect(h.stdout()).toContain('Undo plan')
    expect(await runCli(['undo'], h.deps)).toBe(0)
    expect(await snapshotStore(env.store)).toEqual(before)
    expect(await runCli(['undo'], h.deps)).toBe(1)
    expect(h.stderr()).toMatch(/already undone/)

    // Second import with --overwrite. A later clock keeps its manifest id
    // strictly after the first import's, so default-undo targets it (ids sort
    // by name; same-second ids would tie on the random hash).
    const h2 = testDeps(env, {
      importers: builtInImporters,
      now: nowSequence(new Date('2026-09-24T13:00:00Z')),
    })
    expect(await runCli(['import', 'notion', EXPORT_ZIP, '--overwrite'], h2.deps)).toBe(0)
    expect(h2.stdout()).toContain('created 3, updated 1, skipped 1')
    expect(await readFile(path.join(env.store, 'Factoring.md'), 'utf8')).toContain('# Factoring')
    expect(await runCli(['undo'], h2.deps)).toBe(0)
    expect(await snapshotStore(env.store)).toEqual(before)
    expect(await readFile(path.join(env.store, 'Factoring.md'), 'utf8')).toBe(userNote)
  })
})

describe('registry', () => {
  it('registers the notion importer for the real bin wiring', () => {
    expect(builtInImporters.notion).toBe(notionImporter)
  })
})
