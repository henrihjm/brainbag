// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'
import { ImportCliError } from './errors.js'

export type CliCommand =
  | {
      kind: 'import'
      source: string
      path: string
      folder?: string
      overwrite: boolean
      includeTrashed: boolean
      dryRun: boolean
    }
  | { kind: 'undo'; importId?: string; dryRun: boolean }
  | { kind: 'help' }
  | { kind: 'version' }

export const USAGE = `brainbag-import — import everything into a Basic Memory store

Usage:
  brainbag-import import <source> <path> [--folder <name>] [--dry-run] [--overwrite]
  brainbag-import undo [<import-id>] [--dry-run]
  brainbag-import --help
  brainbag-import --version

Sources: keep and md are available now; obsidian, notion,
apple-notes, chatgpt, and claude land in separate importer PRs

Options:
  --folder <name>      Store subfolder the import targets
  --dry-run            Print the plan (or the undo restore plan) and write nothing
  --overwrite          Update existing notes in place, backing up prior bytes
  --include-trashed    Keep import: also import notes trashed in Google Keep

Exit codes: 0 success (including nothing-to-do reports); non-zero on error.`

/**
 * Pure argv parsing. Throws `ImportCliError` with exit code 2 for usage
 * problems; command dispatch (known source, readable input) happens later so
 * the parser stays testable without a store.
 */
export function parseCliArgs(argv: string[]): CliCommand {
  const [head, ...rest] = argv
  if (head === undefined || head === '--help' || head === '-h' || head === 'help') {
    return { kind: 'help' }
  }
  if (head === '--version' || head === '-v' || head === 'version') {
    return { kind: 'version' }
  }
  if (head === 'import') return parseImport(rest)
  if (head === 'undo') return parseUndo(rest)
  throw new ImportCliError(`unknown command '${head}'`, 2, { hint: USAGE })
}

function parseImport(rest: string[]): CliCommand {
  const positional: string[] = []
  let folder: string | undefined
  let overwrite = false
  let includeTrashed = false
  let dryRun = false
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg === undefined) break
    if (arg === '--folder') {
      const value = rest[i + 1]
      if (value === undefined) {
        throw new ImportCliError('--folder requires a value', 2, { hint: USAGE })
      }
      folder = validateFolder(value)
      i += 1
    } else if (arg === '--overwrite') {
      overwrite = true
    } else if (arg === '--include-trashed') {
      includeTrashed = true
    } else if (arg === '--dry-run') {
      dryRun = true
    } else if (arg.startsWith('--')) {
      throw new ImportCliError(`unknown flag '${arg}' for import`, 2, { hint: USAGE })
    } else {
      positional.push(arg)
    }
  }
  if (positional.length > 2) {
    throw new ImportCliError(`unexpected argument '${positional[2]}'`, 2, { hint: USAGE })
  }
  const [source, importPath] = positional
  if (source === undefined || importPath === undefined) {
    throw new ImportCliError('import requires <source> <path>', 2, { hint: USAGE })
  }
  return {
    kind: 'import',
    source,
    path: importPath,
    folder,
    overwrite,
    includeTrashed,
    dryRun,
  }
}

function parseUndo(rest: string[]): CliCommand {
  const positional: string[] = []
  let dryRun = false
  for (const arg of rest) {
    if (arg === '--dry-run') dryRun = true
    else if (arg.startsWith('--')) {
      throw new ImportCliError(`unknown flag '${arg}' for undo`, 2, { hint: USAGE })
    } else positional.push(arg)
  }
  const [importId, extra] = positional
  if (extra !== undefined) {
    throw new ImportCliError(`unexpected argument '${extra}'`, 2, { hint: USAGE })
  }
  return { kind: 'undo', importId, dryRun }
}

function validateFolder(value: string): string {
  if (value.length === 0) {
    throw new ImportCliError('--folder cannot be empty', 2, { hint: USAGE })
  }
  if (path.isAbsolute(value) || value.split(/[\\/]/).includes('..')) {
    throw new ImportCliError(
      `--folder must be a relative store subfolder, got '${value}'`,
      2,
      { hint: USAGE },
    )
  }
  return value
}
