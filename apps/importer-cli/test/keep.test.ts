import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildZip } from './zip-writer.js'
import { createKeepImporter, usecToIso } from '../src/importers/keep.js'
import { runImport } from '../src/pipeline.js'
import { runUndo } from '../src/undo.js'
import { snapshotStore } from '../src/store.js'
import { makeTestEnv, testDeps } from './helpers.js'

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'keep-takeout', 'Takeout', 'Keep')

async function fixture(name: string): Promise<Buffer> {
  return readFile(path.join(FIXTURES, name))
}

async function writeSourceZip(
  env: Awaited<ReturnType<typeof makeTestEnv>>,
  entries: Parameters<typeof buildZip>[0],
): Promise<string> {
  const { writeFile } = await import('node:fs/promises')
  const zipPath = path.join(env.sourceDir, 'takeout.zip')
  await writeFile(zipPath, buildZip(entries))
  return zipPath
}

function importer(): ReturnType<typeof createKeepImporter> {
  return createKeepImporter()
}

async function fullTakeout(): Promise<Parameters<typeof buildZip>[0]> {
  return [
    { name: 'Takeout/Keep/labeled-note.json', data: await fixture('labeled-note.json') },
    { name: 'Takeout/Keep/checklist-note.json', data: await fixture('checklist-note.json') },
    { name: 'Takeout/Keep/no-title.json', data: await fixture('no-title.json') },
    { name: 'Takeout/Keep/trashed-note.json', data: await fixture('trashed-note.json') },
    { name: 'Takeout/Keep/labeled-note.html', data: await fixture('labeled-note.html') },
    { name: 'Takeout/Keep/LABELS.txt', data: await fixture('LABELS.txt') },
    { name: 'Takeout/Keep/photo.png', data: await fixture('photo.png') },
    { name: 'Takeout/other-service/index.html', data: '<html></html>' },
  ]
}

describe('keep importer — round trip', () => {
  it('imports notes with labels, ISO timestamps, checklists, and attachment lines', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, await fullTakeout())
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error(`expected imported, got ${outcome.kind}`)
    // 3 imported (trashed skipped by default).
    expect(outcome.summary.created).toBe(3)
    expect(outcome.summary.skipped).toBe(5)

    // Labels become tags; us timestamps become ISO strings. The framework's
    // frontmatter renders every scalar quoted and lists as quoted blocks.
    const lunch = await readFile(path.join(env.store, 'keep', 'Lunch spots.md'), 'utf8')
    expect(lunch).toContain('title: "Lunch spots"')
    expect(lunch).toContain('type: "note"')
    expect(lunch).toContain('- "food"')
    expect(lunch).toContain('- "trips"')
    expect(lunch).toContain('created: "2023-01-01T00:00:00.000Z"')
    expect(lunch).toContain('modified: "2023-01-02T00:00:00.000Z"')
    expect(lunch).toContain('Ideas from last week.')
    // Attachments are reported as observations, never copied.
    expect(lunch).toContain('- [attachment] photo.png (image/png)')
    expect(await snapshotStore(env.store)).not.toContain('photo.png')

    // Checklists convert to task syntax with checked/unchecked state.
    const pack = await readFile(path.join(env.store, 'keep', 'Pack list.md'), 'utf8')
    expect(pack).toContain('- [x] Passport')
    expect(pack).toContain('- [ ] Charger')
    expect(pack).toContain('Clothes and chargers.')

    // HTML mirror, LABELS.txt, and the unrelated Takeout dir are skipped with reasons.
    const plan = await importer().plan({ path: zipPath }, {
      folder: undefined,
      overwrite: false,
      includeTrashed: false,
      storePath: env.store,
      sourcePath: zipPath,
      manifestId: 'imp_x',
      backupsDir: env.backupsDir,
    })
    const reasons = plan.skipped.map((s) => `${s.sourceItem}: ${s.reason}`)
    expect(reasons).toContain('Takeout/Keep HTML mirrors: 1 file(s) skipped (HTML previews of the notes)')
    expect(reasons).toContain('Takeout/Keep/LABELS.txt: labels file (labels are read from the note JSON)')
    expect(reasons).toContain('Takeout/Keep attachments: 1 file(s) skipped (binary attachments are not imported)')
    expect(reasons).toContain('Takeout/other-service/index.html: outside Takeout/Keep/')
  })

  it('falls back through the title chain: field, first text line, first checklist item', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, await fullTakeout())
    await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    // no-title.json: first text line becomes the title and is dropped from the body.
    // (sanitizeSegment strips the trailing period, so the name ends 'body.md'.)
    const fallback = await readFile(
      path.join(env.store, 'keep', 'First line becomes the title and is dropped from the body.md'),
      'utf8',
    )
    expect(fallback).toContain('title: "First line becomes the title and is dropped from the body."')
    expect(fallback).not.toContain('First line becomes the title and is dropped from the body.\nSecond line stays')
    expect(fallback).toContain('Second line stays in the body.')
  })

  it('honors --folder instead of the default keep/ folder', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'Takeout/Keep/labeled-note.json', data: await fixture('labeled-note.json') },
    ])
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { folder: 'notes/keep', overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported')
    const note = await readFile(path.join(env.store, 'notes', 'keep', 'Lunch spots.md'), 'utf8')
    expect(note).toContain('title: "Lunch spots"')
  })
})

describe('keep importer — trash policy', () => {
  it('skips trashed notes by default and imports them with --include-trashed', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, await fullTakeout())
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, includeTrashed: true, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported')
    expect(outcome.summary.created).toBe(4)
    const trashed = await readFile(path.join(env.store, 'keep', 'Old coupon.md'), 'utf8')
    expect(trashed).toContain('title: "Old coupon"')
  })
})

describe('keep importer — validation before writes', () => {
  it('rejects malformed JSON with the entry named and zero writes', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'Takeout/Keep/good.json', data: '{"title": "ok"}' },
      { name: 'Takeout/Keep/broken.json', data: '{"title": ' },
    ])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/broken\.json/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('errors clearly when the archive has no Takeout/Keep/ notes', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [{ name: 'other/notes.txt', data: 'hi' }])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/no Google Keep notes/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('enforces the uncompressed-size cap before extracting anything', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'Takeout/Keep/big.json', data: JSON.stringify({ title: 'x'.repeat(4096) }), deflate: true },
    ])
    const before = await snapshotStore(env.store)
    await expect(
      runImport(
        createKeepImporter({ maxUncompressedBytes: 1024 }),
        { path: zipPath },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(/over the .* cap/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })
})

describe('keep importer — dry run, conflicts, undo', () => {
  it('dry-run reports the plan and writes nothing', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, await fullTakeout())
    const before = await snapshotStore(env.store)
    const outcome = await runImport(
      importer(),
      { path: zipPath },
      { overwrite: false, dryRun: true },
      h.deps,
    )
    if (outcome.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(outcome.plan.notes.map((n) => n.action)).toEqual(['create', 'create', 'create'])
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('skips an existing note without --overwrite and updates it with --overwrite', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'Takeout/Keep/labeled-note.json', data: await fixture('labeled-note.json') },
    ])
    const first = await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    if (first.kind !== 'imported') throw new Error('expected imported')
    expect(first.summary.created).toBe(1)
    const second = await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    if (second.kind !== 'imported') throw new Error('expected imported')
    expect(second.summary.created).toBe(0)
    expect(second.summary.skipped).toBe(1)
    const third = await runImport(importer(), { path: zipPath }, { overwrite: true, dryRun: false }, h.deps)
    if (third.kind !== 'imported') throw new Error('expected imported')
    expect(third.summary.updated).toBe(1)
  })

  it('undo restores the store byte-for-byte after an import', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, await fullTakeout())
    await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    const undone = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    if (undone.kind !== 'undone') throw new Error(`expected undone, got ${undone.kind}`)
    // All three notes were created, so undo deletes them.
    expect(undone.deleted).toBe(3)
    expect((await snapshotStore(env.store)).size).toBe(0)
    // And a second undo refuses: the manifest is already consumed.
    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/already undone/)
  })
})

describe('usecToIso', () => {
  it('converts microseconds since epoch to ISO UTC and rejects invalid input', () => {
    expect(usecToIso(1672531200000000)).toBe('2023-01-01T00:00:00.000Z')
    expect(usecToIso(0)).toBeUndefined()
    expect(usecToIso(-5)).toBeUndefined()
    expect(usecToIso('not a number')).toBeUndefined()
    expect(usecToIso(undefined)).toBeUndefined()
  })
})

describe('keep importer — duplicate titles', () => {
  it('disambiguates same-titled notes with (2), (3) suffixes', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const zipPath = await writeSourceZip(env, [
      { name: 'Takeout/Keep/a.json', data: '{"title": "Same", "textContent": "one"}' },
      { name: 'Takeout/Keep/b.json', data: '{"title": "Same", "textContent": "two"}' },
      { name: 'Takeout/Keep/c.json', data: '{"title": "Same", "textContent": "three"}' },
    ])
    const outcome = await runImport(importer(), { path: zipPath }, { overwrite: false, dryRun: false }, h.deps)
    if (outcome.kind !== 'imported') throw new Error('expected imported')
    expect(outcome.summary.created).toBe(3)
    const one = await readFile(path.join(env.store, 'keep', 'Same.md'), 'utf8')
    const two = await readFile(path.join(env.store, 'keep', 'Same (2).md'), 'utf8')
    const three = await readFile(path.join(env.store, 'keep', 'Same (3).md'), 'utf8')
    expect(one).toContain('one')
    expect(two).toContain('two')
    expect(three).toContain('three')
  })
})
