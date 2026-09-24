// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Tool-surface types for the hosted-sync data layer — spec (art_bnlQPtx5).
 *
 * These are the shapes the sync protocol (manifest, file routes) and the
 * device/codes routes speak. Database rows stay behind the sync modules.
 */

/** One file's versioned metadata, as the manifest and file routes return it. */
export interface SyncFile {
  /** Store-relative, POSIX separators: "notes/icebergs.md". */
  path: string;
  /** sha256 of the stored contents; null on tombstone rows. */
  hash: string | null;
  /** Per-file, monotonic, never reused. */
  version: number;
  /** True on tombstones, which reserve the path so other devices learn of the deletion. */
  deleted: boolean;
  /** Server clock at the write. */
  modifiedAt: Date;
}

/** `GET /api/sync/manifest` result: every change since the caller's cursor. */
export interface ManifestResult {
  files: SyncFile[];
  /** Highest `seq` returned — or the caller's `since` when nothing is new. */
  cursor: number;
}

/**
 * Guarded-write outcome for PUT (content) and DELETE (tombstone): 201 on
 * create, 200 on update, 404 when deleting a path that never existed, and
 * 409 on a stale If-Match — the stored copy is never touched. `current` is
 * null when the caller expected a version of a path that does not exist.
 */
export type WriteOutcome =
  | { status: 200 | 201; file: SyncFile }
  | { status: 404 }
  | { status: 409; current: SyncFile | null };
