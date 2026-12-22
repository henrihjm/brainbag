// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { findBm } from './bm.js'
import { parseCliArgs, USAGE, type CliCommand } from './args.js'
import { ImportCliError, describeError } from './errors.js'
import { createStderrSink } from './progress.js'
import { renderPlan, renderUndoPlan } from './render.js'
import { runImport, type ImportDeps } from './pipeline.js'
import { runUndo } from './undo.js'
import type { Importer, SourceId } from './types.js'

export interface CliDeps {
  env: NodeJS.ProcessEnv
  home: string
  stdout: NodeJS.WritableStream
  stderr: NodeJS.WritableStream
  /** Whether stderr is a terminal (progress rendering adapts). */
  tty: boolean
  now: () => Date
  resolveBm: () => Promise<string | null>
  spawnReindex?: (bmPath: string, storePath: string) => Promise<void>
  /** Registered importers; the seven real ones land in separate PRs. */
  importers: Partial<Record<SourceId, Importer>>
}

/** Real process wiring; tests inject their own CliDeps instead. */
export function realDeps(importers: Partial<Record<SourceId, Importer>> = {}): CliDeps {
  return {
    env: process.env,
    home: homedir(),
    stdout: process.stdout,
    stderr: process.stderr,
    tty: process.stderr.isTTY === true,
    now: () => new Date(),
    resolveBm: () => findBm(process.env),
    importers,
  }
}

/**
 * Run one CLI invocation; returns the process exit code (0 success including
 * nothing-to-do, 2 usage, 1 error) so tests never need to spawn a process.
 */
export async function runCli(argv: string[], deps: CliDeps): Promise<number> {
  let command: CliCommand
  try {
    command = parseCliArgs(argv)
  } catch (error) {
    return printError(error, deps)
  }
  try {
    switch (command.kind) {
      case 'help':
        deps.stdout.write(`${USAGE}\n`)
        return 0
      case 'version':
        deps.stdout.write(`brainbag-import ${readVersion()}\n`)
        return 0
      case 'import':
        return await importCommand(command, deps)
      case 'undo':
        return await undoCommand(command, deps)
    }
  } catch (error) {
    return printError(error, deps)
  }
}

function printError(error: unknown, deps: CliDeps): number {
  if (error instanceof ImportCliError) {
    deps.stderr.write(`error: ${error.message}\n`)
    if (error.hint !== undefined) deps.stderr.write(`hint: ${error.hint}\n`)
    return error.exitCode
  }
  deps.stderr.write(`error: ${describeError(error)}\n`)
  return 1
}

async function importCommand(
  command: Extract<CliCommand, { kind: 'import' }>,
  deps: CliDeps,
): Promise<number> {
  const importer = deps.importers[command.source as SourceId]
  if (importer === undefined) {
    throw new ImportCliError(`no importer registered for source '${command.source}'`, 2, {
      hint: 'available now: keep, md — obsidian, notion, apple-notes, chatgpt, claude land in separate PRs',
    })
  }
  const importDeps: ImportDeps = {
    env: deps.env,
    home: deps.home,
    now: deps.now,
    resolveBm: deps.resolveBm,
    spawnReindex: deps.spawnReindex,
    onProgress: createStderrSink(deps.stderr, deps.tty),
  }
  const outcome = await runImport(
    importer,
    { path: command.path },
    {
      folder: command.folder,
      overwrite: command.overwrite,
      includeTrashed: command.includeTrashed,
      dryRun: command.dryRun,
    },
    importDeps,
  )
  if (outcome.kind === 'dry-run') {
    deps.stdout.write(`Dry run — nothing was written.\n${renderPlan(outcome.plan)}\n`)
    return 0
  }
  const s = outcome.summary
  deps.stdout.write(
    `Imported from ${outcome.manifest.source}: created ${s.created}, updated ${s.updated}, skipped ${s.skipped}\n`,
  )
  deps.stdout.write(`Manifest: ${s.manifestPath}\n`)
  if (s.reindex === 'failed') {
    deps.stderr.write(`warning: \`bm reindex --search\` failed (non-fatal): ${s.reindexError}\n`)
  }
  return 0
}

async function undoCommand(
  command: Extract<CliCommand, { kind: 'undo' }>,
  deps: CliDeps,
): Promise<number> {
  const outcome = await runUndo(
    { env: deps.env, home: deps.home, now: deps.now },
    { importId: command.importId, dryRun: command.dryRun },
  )
  if (outcome.kind === 'dry-run') {
    deps.stdout.write(
      `Dry run — nothing was written.\n${renderUndoPlan(outcome.manifestId, outcome.items)}\n`,
    )
    return 0
  }
  deps.stdout.write(
    `Undone ${outcome.manifestId}: deleted ${outcome.deleted}, restored ${outcome.restored}\n`,
  )
  return 0
}

/** Read the version from this package's package.json; dev and dist both resolve. */
function readVersion(): string {
  try {
    const raw = readFileSync(new URL('../package.json', import.meta.url), 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed === 'object' && parsed !== null) {
      const version = (parsed as { version?: unknown }).version
      if (typeof version === 'string') return version
    }
  } catch {
    // --version must never crash; fall through to the dev marker.
  }
  return '0.0.0-dev'
}
