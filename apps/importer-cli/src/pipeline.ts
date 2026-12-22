// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import path from 'node:path'
import { describeError, ImportCliError, PartialImportError } from './errors.js'
import { isDirectory, readTextFileOrNull } from './fsio.js'
import { runBmReindex } from './bm.js'
import { backupsDir, manifestsDir, resolveStorePath, type HomeEnv } from './paths.js'
import { makeManifestId, writeManifest } from './manifest.js'
import { silentSink } from './progress.js'
import type {
  Importer,
  ImportManifest,
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ProgressSink,
  SourceRef,
} from './types.js'

export interface ImportDeps extends HomeEnv {
  now: () => Date
  resolveBm: () => Promise<string | null>
  /** Overridable for tests; defaults to spawning `bm reindex --search`. */
  spawnReindex?: (bmPath: string, storePath: string) => Promise<void>
  onProgress?: ProgressSink
}

export interface ImportRequest {
  folder?: string
  overwrite: boolean
  /** keep: import notes trashed in Google Keep. */
  includeTrashed?: boolean
  dryRun: boolean
}

export type ImportOutcome =
  | { kind: 'dry-run'; plan: ImportPlan; storePath: string }
  | { kind: 'imported'; manifest: ImportManifest; summary: ImportSummary }

export interface ImportSummary {
  created: number
  updated: number
  skipped: number
  manifestId: string
  manifestPath: string
  reindex: 'ran' | 'skipped-no-writes' | 'failed'
  reindexError?: string
}

/**
 * The shared import pipeline (spec art_nax4Okr5 §"Every import follows one
 * pipeline"): preflight -> plan (zero writes) -> optional dry-run exit ->
 * execute -> record manifest + best-effort reindex. The importer owns parse
 * (plan) and execute (run); the pipeline owns everything every source shares.
 */
export async function runImport(
  importer: Importer,
  input: SourceRef,
  request: ImportRequest,
  deps: ImportDeps,
): Promise<ImportOutcome> {
  // Phase: start. Validate bm and the store before anything else — a bad
  // environment or unreadable source must leave the store untouched.
  const storePath = await resolveStorePath(deps, readTextFileOrNull)
  if (!(await isDirectory(storePath))) {
    throw new ImportCliError(`Basic Memory store not found at ${storePath}`, 1, {
      hint: 'install basic-memory first (./install.sh), then create the default project with `bm project add <name> <path> --default`',
    })
  }
  const bmPath = await deps.resolveBm()
  if (bmPath === null) {
    throw new ImportCliError(
      'bm executable not found on PATH — install it with: uv tool install basic-memory --prerelease=allow',
      1,
      {
        hint: './install.sh sets this up; re-run it or install basic-memory manually',
      },
    )
  }

  const manifestId = makeManifestId(importer.source, deps.now())
  const opts: ImportOptions = {
    folder: request.folder,
    overwrite: request.overwrite,
    includeTrashed: request.includeTrashed,
    storePath,
    sourcePath: path.resolve(input.path),
    manifestId,
    backupsDir: backupsDir(deps),
  }

  // Phase: plan. The importer parses fully and classifies every target; nothing
  // has been written, so a malformed source exits here with the store untouched.
  const plan = await importer.plan(input, opts)
  if (request.dryRun) {
    return { kind: 'dry-run', plan, storePath }
  }

  // Phase: execute.
  const on = deps.onProgress ?? silentSink
  let result: ImportRunResult
  try {
    result = await importer.run(plan, opts, on)
  } catch (cause) {
    if (cause instanceof PartialImportError) {
      // Record what actually landed so undo can restore it, then surface the id.
      const manifestPath = await writeManifest(manifestsDir(deps), {
        id: manifestId,
        source: importer.source,
        ranAt: deps.now().toISOString(),
        store: storePath,
        entries: cause.entries,
      })
      throw new ImportCliError(cause.message, 1, {
        hint: `manifest ${manifestPath} records what was written; run \`brainbag-import undo ${manifestId}\` to restore it`,
      })
    }
    throw cause
  }

  // Phase: record.
  const manifest: ImportManifest = {
    id: manifestId,
    source: importer.source,
    ranAt: deps.now().toISOString(),
    store: storePath,
    entries: result.entries,
  }
  const manifestPath = await writeManifest(manifestsDir(deps), manifest)

  const created = result.entries.filter((e) => e.action === 'created').length
  const summary: ImportSummary = {
    created,
    updated: result.entries.length - created,
    skipped:
      plan.notes.filter((n) => n.action === 'skip').length +
      plan.skipped.length +
      (result.skipped ?? 0),
    manifestId,
    manifestPath,
    reindex: 'skipped-no-writes',
  }
  if (result.entries.length > 0) {
    try {
      const reindex = deps.spawnReindex ?? ((bm: string) => runBmReindex(bm, deps.env))
      await reindex(bmPath, storePath)
      summary.reindex = 'ran'
    } catch (cause) {
      // Best-effort by design (locked decision 3) — reported, never fatal.
      summary.reindex = 'failed'
      summary.reindexError = describeError(cause)
    }
  }
  return { kind: 'imported', manifest, summary }
}
