// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from '../src/checksum.js'
import { ImportCliError, PartialImportError } from '../src/errors.js'
import { classifyTargets, executeNativePlan, resolveInsideStore } from '../src/executor.js'
import { silentSink } from '../src/progress.js'
import { makeTestEnv, syntheticImporterDrafts } from './helpers.js'
import type { ImportOptions, PlannedNote, ProgressSink } from '../src/types.js'

async function makeOpts(overrides: Partial<ImportOptions> = {}): Promise<ImportOptions> {
  const env = await makeTestEnv()
  return {
    folder: undefined,
    overwrite: false,
    storePath: env.store,
    sourcePath: env.sourceDir,
    manifestId: 'imp_20260924T120000Z_1a2b3c4d',
    backupsDir: env.backupsDir,
    ...overrides,
  }
}

function progressSpy(): ProgressSink & {
  notes: Array<{ done: number; total: number; label: string }>
} {
  const notes: Array<{ done: number; total: number; label: string }> = []
  return {
    note: (done, total, label) => notes.push({ done, total, label }),
    spin: () => {},
    notes,
  }
}

describe('resolveInsideStore', () => {
  it('accepts plain relative paths', () => {
    expect(resolveInsideStore('/store', 'notes/a.md')).toBe(path.resolve('/store/notes/a.md'))
  })

  it('rejects traversal outside the store', () => {
    expect(() => resolveInsideStore('/store', '../escape.md')).toThrow(ImportCliError)
    expect(() => resolveInsideStore('/store', '/absolute/escape.md')).toThrow(ImportCliError)
    expect(() => resolveInsideStore('/store', '')).toThrow(ImportCliError)
    expect(() => resolveInsideStore('/store', 'notes/../../../escape.md')).toThrow(ImportCliError)
  })
})

describe('classifyTargets', () => {
  it('classifies absent files as create', async () => {
    const env = await makeTestEnv()
    const notes = await classifyTargets(
      env.store,
      syntheticImporterDrafts([{ rel: 'chats/a.md', content: '# A' }]),
      false,
    )
    expect(notes).toHaveLength(1)
    expect(notes[0]?.action).toBe('create')
    expect(notes[0]?.targetPath).toBe('chats/a.md')
    expect(notes[0]?.sourceItem).toBe('chats/a.md')
  })

  it('classifies existing files as skip without --overwrite and update with it', async () => {
    const env = await makeTestEnv()
    await mkdir(path.join(env.store, 'notes'), { recursive: true })
    await writeFile(path.join(env.store, 'notes', 'keep.md'), 'user content', 'utf8')
    const drafts = syntheticImporterDrafts([{ rel: 'notes/keep.md', content: 'import content' }])

    const withoutFlag = await classifyTargets(env.store, drafts, false)
    expect(withoutFlag[0]?.action).toBe('skip')
    expect(withoutFlag[0]?.reason).toContain('--overwrite')

    const withFlag = await classifyTargets(env.store, drafts, true)
    expect(withFlag[0]?.action).toBe('update')
  })
})

describe('executeNativePlan', () => {
  it('writes created notes and reports null previous checksums', async () => {
    const opts = await makeOpts()
    const notes: PlannedNote[] = [
      { sourceItem: 'a.md', targetPath: 'chats/a.md', action: 'create', content: '# draft' },
      { sourceItem: 'b.md', targetPath: 'chats/b.md', action: 'create', content: '# draft' },
    ]
    const on = progressSpy()
    const result = await executeNativePlan({ source: 'md', notes, skipped: [] }, opts, on)
    expect(result.entries).toHaveLength(2)
    expect(result.entries[0]).toEqual({
      file: 'chats/a.md',
      action: 'created',
      previousChecksum: null,
    })
    expect(await readFile(path.join(opts.storePath, 'chats/a.md'), 'utf8')).toBe('# draft')
    expect(on.notes).toEqual([
      { done: 1, total: 2, label: 'chats/a.md' },
      { done: 2, total: 2, label: 'chats/b.md' },
    ])
  })

  it('backs up and updates existing notes with --overwrite', async () => {
    const opts = await makeOpts({ overwrite: true })
    await mkdir(path.join(opts.storePath, 'notes'), { recursive: true })
    await writeFile(path.join(opts.storePath, 'notes/keep.md'), 'user content', 'utf8')
    const notes: PlannedNote[] = [
      { sourceItem: 'keep.md', targetPath: 'notes/keep.md', action: 'update', content: 'import content' },
    ]
    const result = await executeNativePlan({ source: 'md', notes, skipped: [] }, opts, silentSink)
    expect(result.entries).toHaveLength(1)
    const entry = result.entries[0]
    expect(entry?.action).toBe('updated')
    expect(entry?.previousChecksum).toBe(sha256Hex(Buffer.from('user content', 'utf8')))
    expect(entry?.backup).toBeDefined()
    const backupAbs = path.join(opts.backupsDir, entry?.backup ?? '')
    expect(await readFile(backupAbs, 'utf8')).toBe('user content')
    expect(await readFile(path.join(opts.storePath, 'notes/keep.md'), 'utf8')).toBe(
      'import content',
    )
  })

  it('downgrades a raced create to skip instead of overwriting without the flag', async () => {
    const opts = await makeOpts()
    await writeFile(path.join(opts.storePath, 'raced.md'), 'user content', 'utf8')
    const notes: PlannedNote[] = [
      { sourceItem: 'raced.md', targetPath: 'raced.md', action: 'create', content: 'import content' },
    ]
    const result = await executeNativePlan({ source: 'md', notes, skipped: [] }, opts, silentSink)
    expect(result.entries).toEqual([])
    expect(result.skipped).toBe(1)
    expect(await readFile(path.join(opts.storePath, 'raced.md'), 'utf8')).toBe('user content')
  })

  it('aborts on write failure and reports what was already written', async () => {
    const opts = await makeOpts()
    // First note lands; second note's target path is inside a regular file, so
    // the write fails mid-run.
    await writeFile(path.join(opts.storePath, 'blocker.md'), 'a file, not a dir', 'utf8')
    const notes: PlannedNote[] = [
      { sourceItem: 'ok.md', targetPath: 'ok/ok.md', action: 'create', content: '# draft' },
      { sourceItem: 'bad.md', targetPath: 'blocker.md/inside.md', action: 'create', content: '# draft' },
    ]
    const failure: unknown = await executeNativePlan(
      { source: 'md', notes, skipped: [] },
      opts,
      silentSink,
    ).then(
      () => null,
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(PartialImportError)
    const partial = failure as PartialImportError
    expect(partial.entries).toEqual([
      { file: 'ok/ok.md', action: 'created', previousChecksum: null },
    ])
    expect(partial.message).toContain("'blocker.md/inside.md'")
    expect(await readFile(path.join(opts.storePath, 'ok/ok.md'), 'utf8')).toBe('# draft')
  })
})
