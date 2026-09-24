// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ImportCliError } from '../src/errors.js'
import {
  isManifestId,
  listManifestFiles,
  makeManifestId,
  readManifest,
  writeManifest,
} from '../src/manifest.js'
import type { ImportManifest } from '../src/types.js'

function sampleManifest(): ImportManifest {
  return {
    id: 'imp_20260924T120000Z_1a2b3c4d',
    source: 'md',
    ranAt: '2026-09-24T12:00:00.000Z',
    store: '/tmp/store',
    entries: [
      { file: 'chats/20231114-Test chat.md', action: 'created', previousChecksum: null },
      {
        file: 'notes/existing.md',
        action: 'updated',
        previousChecksum: 'a'.repeat(64),
        backup: 'imp_20260924T120000Z_1a2b3c4d/notes/existing.md',
      },
    ],
  }
}

describe('makeManifestId', () => {
  it('produces imp_<utcstamp>_<shorthash> ids', () => {
    const id = makeManifestId('md', new Date('2026-09-24T12:00:00Z'))
    expect(isManifestId(id)).toBe(true)
    expect(id.startsWith('imp_20260924T120000Z_')).toBe(true)
  })

  it('never repeats an id for the same timestamp', () => {
    const now = new Date('2026-09-24T12:00:00Z')
    expect(makeManifestId('md', now)).not.toBe(makeManifestId('md', now))
  })

  it('rejects ids that do not match the format', () => {
    expect(isManifestId('imp_../../etc/passwd')).toBe(false)
    expect(isManifestId('not-an-id')).toBe(false)
  })
})

describe('manifest write/read round-trip', () => {
  it('round-trips a manifest through disk unchanged', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brainbag-manifest-'))
    const manifest = sampleManifest()
    const file = await writeManifest(dir, manifest)
    expect(file.endsWith(`${manifest.id}.json`)).toBe(true)
    expect(await readManifest(file)).toEqual(manifest)
  })

  it('rejects malformed manifest files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brainbag-manifest-'))
    const notJson = path.join(dir, 'imp_20260924T120000Z_1a2b3c4d.json')
    await writeFile(notJson, 'not json at all', 'utf8')
    await expect(readManifest(notJson)).rejects.toThrow(/not valid JSON/)

    const wrongShape = path.join(dir, 'imp_20260924T120001Z_1a2b3c4d.json')
    await writeFile(wrongShape, JSON.stringify({ id: 'x', entries: 'nope' }), 'utf8')
    await expect(readManifest(wrongShape)).rejects.toThrow(/malformed/)
  })

  it('reports a missing manifest file clearly', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brainbag-manifest-'))
    const missing = path.join(dir, 'imp_20260924T120002Z_1a2b3c4d.json')
    await expect(readManifest(missing)).rejects.toThrow(/no import manifest/)
    await expect(readManifest(missing)).rejects.toThrow(ImportCliError)
  })
})

describe('listManifestFiles', () => {
  it('returns only manifests, sorted chronologically by id stamp', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brainbag-manifest-'))
    await writeFile(path.join(dir, 'imp_20260924T120100Z_00000002.json'), '{}')
    await writeFile(path.join(dir, 'imp_20260924T120000Z_00000001.json'), '{}')
    await writeFile(path.join(dir, 'readme.txt'), 'noise')
    expect(await listManifestFiles(dir)).toEqual([
      'imp_20260924T120000Z_00000001.json',
      'imp_20260924T120100Z_00000002.json',
    ])
  })

  it('returns an empty list for a missing dir', async () => {
    expect(await listManifestFiles('/nonexistent-brainbag-dir')).toEqual([])
  })
})
