// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Shared importer-contract types (spec art_nax4Okr5, "Importer contract").
 *
 * Every import — native or wrapped — implements the same `Importer` interface
 * and flows through the same plan / dry-run / execute / record phases.
 */

/** The seven planned import sources. */
export type SourceId =
  | 'obsidian'
  | 'notion'
  | 'keep'
  | 'apple-notes'
  | 'chatgpt'
  | 'claude'
  | 'md'

/** The user-supplied input for one import run. */
export interface SourceRef {
  /** Directory (obsidian) or archive/JSON file (the rest), as given on the command line. */
  path: string
}

export interface ImportOptions {
  /** --folder: store subfolder the importer should place notes in. */
  folder?: string
  /** --overwrite: update existing notes in place, backing up their prior bytes. */
  overwrite: boolean
  /** --include-trashed (keep): import notes Google Keep has in the trash. */
  includeTrashed?: boolean
  /** Absolute path of the Basic Memory store (resolved + validated by preflight). */
  storePath: string
  /** Absolute path of the source being imported. */
  sourcePath: string
  /** Assigned by the pipeline; importers must not invent one. */
  manifestId: string
  /** State dir where pre-import backups for this manifest live. */
  backupsDir: string
}

export interface PlannedNote {
  /** Where the note came from in the source (vault-relative path, conversation title, …). */
  sourceItem: string
  /** Store-relative note path, using bm-compatible naming. */
  targetPath: string
  action: 'create' | 'update' | 'skip'
  /** Why a note was skipped, or what conflict was detected. */
  reason?: string
  /**
   * Exact Markdown file content to write. Native importers set it; wrapped
   * importers (which shell out to bm) leave it unset.
   */
  content?: string
}

export interface SkippedItem {
  sourceItem: string
  reason: string
}

export interface ImportPlan {
  source: SourceId
  notes: PlannedNote[]
  skipped: SkippedItem[]
}

export interface ProgressSink {
  /** Determinate, per-note progress. */
  note(done: number, total: number, label: string): void
  /** Indeterminate progress (wrapped imports: bm gives no per-note signals). */
  spin(label: string): void
}

export interface ImportRunResult {
  /** One entry per file the run actually touched, in write order. */
  entries: ManifestEntry[]
  /** Notes skipped at execute time (e.g. they appeared between plan and run). */
  skipped?: number
}

export interface Importer {
  readonly source: SourceId
  /** Parse the source fully; resolve collisions and predicted targets. No writes. */
  plan(input: SourceRef, opts: ImportOptions): Promise<ImportPlan>
  /** Execute a plan: native importers write Markdown directly; wrapped ones shell out to bm. */
  run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink): Promise<ImportRunResult>
}

export interface ManifestEntry {
  /** Store-relative path. */
  file: string
  action: 'created' | 'updated'
  /** sha256 of the file's pre-import bytes; null when the file was created. */
  previousChecksum: string | null
  /** Backup path relative to the state backups dir, for updated files. */
  backup?: string
}

export interface ImportManifest {
  /** imp_<utcstamp>_<shorthash>, e.g. imp_20260924T120000Z_1a2b3c4d */
  id: string
  source: SourceId
  ranAt: string
  /** Absolute path of the Basic Memory store the import wrote to. */
  store: string
  entries: ManifestEntry[]
  /** Set once `brainbag-import undo` has consumed the manifest. */
  undone?: boolean
  undoneAt?: string
}

/** One restore action of an undo (real or dry-run). */
export interface UndoPlanItem {
  file: string
  action: 'delete' | 'restore'
  backup?: string
}
