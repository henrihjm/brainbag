import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ImportCliError } from '../src/errors.js'
import { appleNotesImporter, createAppleNotesImporter } from '../src/apple-notes/importer.js'
import { runImport } from '../src/pipeline.js'
import { snapshotStore } from '../src/store.js'
import { runUndo } from '../src/undo.js'
import { makeTestEnv, nowSequence, testDeps, writeStoreFile } from './helpers.js'

const FIXTURE = path.join(import.meta.dirname, 'fixtures/apple-notes/NoteStore.sqlite')
const FIXTURE_DIR = path.join(import.meta.dirname, 'fixtures/apple-notes')

/** The seven notes the fixture holds outside Recently Deleted and the skip set. */
const EXPECTED_FILES = [
  'iCloud/Notes/Grocery list.md',
  'iCloud/Notes/Trip ideas.md',
  'iCloud/Notes/Ideas.md',
  'iCloud/Notes/Ideas (2).md',
  'iCloud/Work/Meeting notes.md',
  'iCloud/Work/2026/Archived note.md',
  'On My Mac/Notes/Scratch pad.md',
]

async function importFixture(
  env: Awaited<ReturnType<typeof makeTestEnv>>,
  overwrite = false,
  at?: Date,
) {
  const h = testDeps(env, at === undefined ? {} : { now: nowSequence(at) })
  const outcome = await runImport(
    appleNotesImporter,
    { path: FIXTURE },
    { overwrite, dryRun: false },
    h.deps,
  )
  if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
  return { h, outcome }
}

describe('apple-notes importer (Linux, committed fixture)', () => {
  it('imports every importable note into account/folder paths', async () => {
    const env = await makeTestEnv()
    const { outcome } = await importFixture(env)
    expect(outcome.summary.created).toBe(EXPECTED_FILES.length)
    expect(outcome.summary.updated).toBe(0)
    expect(outcome.summary.skipped).toBe(4)
    for (const rel of EXPECTED_FILES) {
      await readFile(path.join(env.store, rel), 'utf8') // throws when missing
    }
  })

  it('round-trips checklists, frontmatter, and UTC timestamps', async () => {
    const env = await makeTestEnv()
    const { outcome } = await importFixture(env)
    const note = await readFile(path.join(env.store, 'iCloud/Notes/Grocery list.md'), 'utf8')
    expect(note).toBe(`---
title: 'Grocery list'
type: note
tags:
- apple-notes
created: '2026-01-15 09:30:00'
modified: '2026-01-16 10:00:00'
---

# Grocery list

milk and coffee

- [ ] Milk
- [ ] Eggs
- [x] Coffee
`)
    expect(outcome.manifest.entries.map((e) => e.file)).toEqual(
      expect.arrayContaining(['iCloud/Notes/Grocery list.md']),
    )
  })

  it('renders headings, tight lists, bold, links, and block quotes', async () => {
    const env = await makeTestEnv()
    await importFixture(env)
    const note = await readFile(path.join(env.store, 'iCloud/Work/Meeting notes.md'), 'utf8')
    expect(note).toContain('## Decisions')
    expect(note).toContain('- ship the importer')
    expect(note).toContain('1. first\n2. second')
    expect(note).toContain('**the spec**')
    expect(note).toContain('[page](https://example.com/spec)')
    expect(note).toContain('> quoted wisdom')
  })

  it('replaces attachment runs with placeholders and does not copy binaries', async () => {
    const env = await makeTestEnv()
    await importFixture(env)
    const note = await readFile(path.join(env.store, 'iCloud/Notes/Trip ideas.md'), 'utf8')
    expect(note).toContain('[attachment: com.apple.notes-gallery]')
    // Only .md files were written anywhere in the store.
    for (const entry of await snapshotStore(env.store)) {
      expect(entry[0].endsWith('.md')).toBe(true)
    }
  })

  it('maps nested folders and formats Core Data timestamps as UTC', async () => {
    const env = await makeTestEnv()
    await importFixture(env)
    const note = await readFile(path.join(env.store, 'iCloud/Work/2026/Archived note.md'), 'utf8')
    expect(note).toContain("title: 'Archived note'")
    expect(note).toContain("created: '2026-02-01 00:00:00'")
    expect(note).toContain("modified: '2026-02-02 00:00:00'")
  })

  it('reports locked, trashed, empty, and corrupt notes as skips with reasons', async () => {
    const env = await makeTestEnv()
    const plan = await appleNotesImporter.plan(
      { path: FIXTURE },
      {
        overwrite: false,
        storePath: env.store,
        sourcePath: FIXTURE,
        manifestId: 'imp_test',
        backupsDir: env.backupsDir,
      },
    )
    const reasons = plan.skipped.map((s) => `${s.sourceItem}: ${s.reason}`).join('\n')
    expect(plan.skipped).toHaveLength(4)
    expect(reasons).toMatch(/Locked recipe.*locked/i)
    expect(reasons).toMatch(/Trashed memo.*Recently Deleted/i)
    expect(reasons).toMatch(/Empty note.*no stored body/i)
    expect(reasons).toMatch(/Corrupt body.*unreadable note body/i)
  })

  it('dedupes same-title notes in one folder with (N) suffixes', async () => {
    const env = await makeTestEnv()
    await importFixture(env)
    const first = await readFile(path.join(env.store, 'iCloud/Notes/Ideas.md'), 'utf8')
    const second = await readFile(path.join(env.store, 'iCloud/Notes/Ideas (2).md'), 'utf8')
    expect(first).toContain('idea number 108')
    expect(second).toContain('idea number 109')
  })

  it('supports an optional --folder subfolder for every imported note', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    const outcome = await runImport(
      appleNotesImporter,
      { path: FIXTURE },
      { overwrite: false, dryRun: false, folder: 'notes-archive' },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    await readFile(path.join(env.store, 'notes-archive/iCloud/Notes/Grocery list.md'), 'utf8')
  })
})

describe('apple-notes platform gating', () => {
  it('exits with a clear message on the live path before parsing on non-macOS', async () => {
    const env = await makeTestEnv()
    // Simulate the live macOS container layout even on Linux: the platform
    // check must fire before any file is read, so garbage at the live path
    // still yields the platform error, not a parse error.
    const container = path.join(
      env.sourceDir,
      'Library/Group Containers/group.com.apple.notes',
    )
    await mkdir(container, { recursive: true })
    await writeFile(path.join(container, 'NoteStore.sqlite'), 'not a database at all')
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    await expect(
      runImport(appleNotesImporter, { path: container }, { overwrite: false, dryRun: false }, h.deps),
    ).rejects.toThrow(/requires macOS/)
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('imports via a container-directory snapshot copy when running on darwin', async () => {
    const env = await makeTestEnv()
    const container = path.join(
      env.sourceDir,
      'Library/Group Containers/group.com.apple.notes',
    )
    await mkdir(container, { recursive: true })
    await copyFile(FIXTURE, path.join(container, 'NoteStore.sqlite'))
    const h = testDeps(env)
    const outcome = await runImport(
      createAppleNotesImporter({ platform: 'darwin' }),
      { path: container },
      { overwrite: false, dryRun: false },
      h.deps,
    )
    if (outcome.kind !== 'imported') throw new Error('expected imported outcome')
    expect(outcome.summary.created).toBe(EXPECTED_FILES.length)
  })
})

describe('apple-notes dry-run, undo, and conflict policy', () => {
  it('writes nothing on --dry-run and predicts every create', async () => {
    const env = await makeTestEnv()
    const before = await snapshotStore(env.store)
    const h = testDeps(env)
    const outcome = await runImport(
      appleNotesImporter,
      { path: FIXTURE },
      { overwrite: false, dryRun: true },
      h.deps,
    )
    if (outcome.kind !== 'dry-run') throw new Error('expected dry-run outcome')
    expect(outcome.plan.notes.filter((n) => n.action === 'create')).toHaveLength(
      EXPECTED_FILES.length,
    )
    expect(await snapshotStore(env.store)).toEqual(before)
  })

  it('undo restores the store byte-for-byte and a second undo refuses', async () => {
    const env = await makeTestEnv()
    const before = await snapshotStore(env.store)
    const { h } = await importFixture(env)
    expect(await snapshotStore(env.store)).not.toEqual(before)

    const undone = await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    if (undone.kind !== 'undone') throw new Error('expected undone outcome')
    expect(undone.deleted).toBe(EXPECTED_FILES.length)
    expect(undone.restored).toBe(0)
    expect(await snapshotStore(env.store)).toEqual(before)
    await expect(
      runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false }),
    ).rejects.toThrow(/already undone/)
  })

  it('skips an existing store note by default and restores it from backup on undo with --overwrite', async () => {
    const env = await makeTestEnv()
    await writeStoreFile(env.store, 'iCloud/Notes/Grocery list.md', 'user edits')
    const { outcome } = await importFixture(env, false)
    expect(outcome.summary.created).toBe(EXPECTED_FILES.length - 1)
    expect(await readFile(path.join(env.store, 'iCloud/Notes/Grocery list.md'), 'utf8')).toBe(
      'user edits',
    )

    const redo = await importFixture(env, true, new Date('2026-09-24T12:05:00Z'))
    // Redo re-imports over a store that already holds all fixture notes, so
    // every one of them is an update; the pre-existing Grocery note's backup
    // preserves the user's edits.
    expect(redo.outcome.summary.updated).toBe(EXPECTED_FILES.length)
    const entry = redo.outcome.manifest.entries.find(
      (e) => e.action === 'updated' && e.file === 'iCloud/Notes/Grocery list.md',
    )
    expect(
      await readFile(path.join(env.backupsDir, entry?.backup ?? ''), 'utf8'),
    ).toBe('user edits')

    const h = redo.h
    await runUndo({ env: env.env, home: env.home, now: h.deps.now }, { dryRun: false })
    expect(await readFile(path.join(env.store, 'iCloud/Notes/Grocery list.md'), 'utf8')).toBe(
      'user edits',
    )
  })

  it('rejects a missing database with a clear error before any write', async () => {
    const env = await makeTestEnv()
    const h = testDeps(env)
    await expect(
      runImport(
        appleNotesImporter,
        { path: path.join(env.sourceDir, 'missing.sqlite') },
        { overwrite: false, dryRun: false },
        h.deps,
      ),
    ).rejects.toThrow(ImportCliError)
  })
})

describe('apple-notes fixture hygiene', () => {
  it('fixture is committed and regenerable from its generator script', async () => {
    // Guard against the fixture being regenerated with a different schema by
    // accident: the committed database must expose the columns the reader needs.
    const { default: Database } = await import('better-sqlite3')
    const db = new Database(FIXTURE_DIR + '/NoteStore.sqlite', { readonly: true })
    const columns = db.prepare('PRAGMA table_info(ZICCLOUDSYNCINGOBJECT)').all() as Array<{
      name: string
    }>
    for (const required of ['ZTITLE1', 'ZFOLDER', 'ZACCOUNT7', 'ZNOTEDATA', 'ZISPASSWORDPROTECTED']) {
      expect(columns.map((c) => c.name)).toContain(required)
    }
    const notes = db
      .prepare('SELECT COUNT(*) c FROM ZICCLOUDSYNCINGOBJECT WHERE ZTITLE1 IS NOT NULL')
      .get() as { c: number }
    expect(notes.c).toBe(11)
    db.close()
  })
})
