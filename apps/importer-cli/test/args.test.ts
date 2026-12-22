// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from 'vitest'
import { parseCliArgs, USAGE } from '../src/args.js'
import { ImportCliError } from '../src/errors.js'

describe('parseCliArgs', () => {
  it('parses a full import command', () => {
    expect(
      parseCliArgs(['import', 'md', '/tmp/vault', '--folder', 'notes', '--dry-run', '--overwrite']),
    ).toEqual({
      kind: 'import',
      source: 'md',
      path: '/tmp/vault',
      folder: 'notes',
      overwrite: true,
      includeTrashed: false,
      dryRun: true,
    })
  })

  it('parses a minimal import command with defaults', () => {
    expect(parseCliArgs(['import', 'obsidian', 'vault'])).toEqual({
      kind: 'import',
      source: 'obsidian',
      path: 'vault',
      folder: undefined,
      overwrite: false,
      includeTrashed: false,
      dryRun: false,
    })
  })

  it('parses undo with and without an id', () => {
    expect(parseCliArgs(['undo'])).toEqual({ kind: 'undo', importId: undefined, dryRun: false })
    expect(parseCliArgs(['undo', 'imp_20260924T120000Z_1a2b3c4d', '--dry-run'])).toEqual({
      kind: 'undo',
      importId: 'imp_20260924T120000Z_1a2b3c4d',
      dryRun: true,
    })
  })

  it('routes help and version', () => {
    expect(parseCliArgs([])).toEqual({ kind: 'help' })
    expect(parseCliArgs(['--help'])).toEqual({ kind: 'help' })
    expect(parseCliArgs(['-v'])).toEqual({ kind: 'version' })
  })

  it('rejects unknown commands and flags with exit code 2', () => {
    expect(() => parseCliArgs(['sync'])).toThrow(ImportCliError)
    expect(() => parseCliArgs(['sync'])).toThrow(expect.objectContaining({ exitCode: 2 }))
    expect(() => parseCliArgs(['import', 'md', 'x', '--force'])).toThrow(/unknown flag '--force'/)
    expect(() => parseCliArgs(['undo', '--all'])).toThrow(/unknown flag '--all'/)
  })

  it('rejects incomplete or overlong import arguments', () => {
    expect(() => parseCliArgs(['import'])).toThrow(/requires <source> <path>/)
    expect(() => parseCliArgs(['import', 'md'])).toThrow(/requires <source> <path>/)
    expect(() => parseCliArgs(['import', 'md', 'a', 'b'])).toThrow(/unexpected argument 'b'/)
    expect(() => parseCliArgs(['import', 'md', 'x', '--folder'])).toThrow(
      /--folder requires a value/,
    )
  })

  it('rejects unsafe folder values', () => {
    expect(() => parseCliArgs(['import', 'md', 'x', '--folder', '..'])).toThrow(
      /relative store subfolder/,
    )
    expect(() => parseCliArgs(['import', 'md', 'x', '--folder', 'a/../..'])).toThrow(
      /relative store subfolder/,
    )
    expect(() => parseCliArgs(['import', 'md', 'x', '--folder', '/abs'])).toThrow(
      /relative store subfolder/,
    )
  })

  it('exposes usage text that documents both commands', () => {
    expect(USAGE).toContain('brainbag-import import <source> <path>')
    expect(USAGE).toContain('brainbag-import undo')
    expect(USAGE).toContain('--dry-run')
    expect(USAGE).toContain('--include-trashed')
  })

  it('parses --include-trashed for keep imports and defaults it off', () => {
    expect(parseCliArgs(['import', 'keep', 'takeout.zip'])).toMatchObject({
      kind: 'import',
      source: 'keep',
      includeTrashed: false,
    })
    expect(
      parseCliArgs(['import', 'keep', 'takeout.zip', '--include-trashed', '--dry-run']),
    ).toMatchObject({ kind: 'import', includeTrashed: true, dryRun: true })
  })
})
