// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Library surface for the future brainbag Tauri app: the importer contract and
 * the shared pipeline/undo machinery, independent of the CLI shell.
 */
export type {
  Importer,
  ImportManifest,
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ManifestEntry,
  PlannedNote,
  ProgressSink,
  SkippedItem,
  SourceId,
  SourceRef,
  UndoPlanItem,
} from './types.js'
export { ImportCliError, PartialImportError } from './errors.js'
export { runImport } from './pipeline.js'
export { planUndo, runUndo } from './undo.js'
export {
  classifyTargets,
  executeNativePlan,
  resolveInsideStore,
  type NoteDraft,
} from './executor.js'
export { snapshotStore, type StoreSnapshot } from './store.js'
export { makeManifestId, readManifest, writeManifest } from './manifest.js'
