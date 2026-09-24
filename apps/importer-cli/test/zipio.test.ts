import { describe, expect, it } from 'vitest'
import { zipSync } from 'fflate'
import { ImportCliError } from '../src/errors.js'
import { DEFAULT_ZIP_CAPS, readZipEntries, type ZipCaps } from '../src/zipio.js'

const BYTES = new TextEncoder().encode('# hello\n')

describe('readZipEntries', () => {
  it('reads entries and filters structural directory entries', () => {
    const entries = readZipEntries(
      zipSync({ 'folder/': new Uint8Array(0), 'folder/page.md': BYTES }),
      'test archive',
    )
    expect(entries.map((e) => e.name)).toEqual(['folder/page.md'])
    expect(new TextDecoder().decode(entries[0]?.data)).toBe('# hello\n')
  })

  it('rejects input that is not a zip archive, with context', () => {
    expect(() => readZipEntries(new Uint8Array([1, 2, 3]), 'mystery archive')).toThrow(
      ImportCliError,
    )
    expect(() => readZipEntries(new Uint8Array([1, 2, 3]), 'mystery archive')).toThrow(
      /mystery archive is not a readable zip archive/,
    )
  })

  it('enforces the per-entry uncompressed cap from the central directory', () => {
    const caps: ZipCaps = { ...DEFAULT_ZIP_CAPS, maxEntryBytes: 4 }
    expect(() => readZipEntries(zipSync({ 'big.md': BYTES }), 'capped archive', caps)).toThrow(
      /entry 'big\.md' is 8 bytes, over the 4-byte per-entry cap/,
    )
  })

  it('enforces the entry-count and total-size caps', () => {
    const two = zipSync({ 'a.md': BYTES, 'b.md': BYTES })
    expect(() =>
      readZipEntries(two, 'counted archive', { ...DEFAULT_ZIP_CAPS, maxEntries: 1 }),
    ).toThrow(/over the 1-entry cap/)
    expect(() =>
      readZipEntries(two, 'sized archive', { ...DEFAULT_ZIP_CAPS, maxTotalBytes: 10 }),
    ).toThrow(/over the 10-byte uncompressed cap/)
  })
})
