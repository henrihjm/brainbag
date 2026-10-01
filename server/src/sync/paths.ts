// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Store-path canonicalization for the sync data layer — spec (art_bnlQPtx5).
 *
 * A store path is relative and POSIX ("notes/icebergs.md"). Traversal is
 * rejected, never resolved: any `..` segment is an error, so a hostile path
 * can never escape the caller's user scope. Duplicate and `.` segments are
 * collapsed — normalization never changes meaning, only redundancy.
 */

/** Protocol cap, enforced before anything touches the database or disk. */
export const MAX_STORE_PATH_LENGTH = 1024;

/** A client-supplied path was rejected: it could escape or corrupt the store. */
export class InvalidPathError extends Error {
  readonly rawPath: string;

  constructor(rawPath: string, reason: string) {
    super(`Invalid store path (${reason}): ${JSON.stringify(rawPath)}`);
    this.name = 'InvalidPathError';
    this.rawPath = rawPath;
  }
}

/**
 * Canonicalize a client-supplied store path, or throw `InvalidPathError`.
 *
 * Rejected: empty paths, absolute paths, backslashes (POSIX separators only),
 * any `..` traversal segment, control characters, leading/trailing
 * whitespace, and anything longer than `MAX_STORE_PATH_LENGTH`. Accepted
 * paths are returned in canonical POSIX form (redundant separators and `.`
 * segments collapsed).
 */
export function normalizeStorePath(raw: string): string {
  if (raw.length === 0) {
    throw new InvalidPathError(raw, 'empty path');
  }
  if (raw.length > MAX_STORE_PATH_LENGTH) {
    throw new InvalidPathError(
      raw,
      `longer than ${MAX_STORE_PATH_LENGTH} characters`,
    );
  }
  if (raw.startsWith('/')) {
    throw new InvalidPathError(raw, 'absolute path');
  }
  if (raw.includes('\\')) {
    throw new InvalidPathError(
      raw,
      'backslash — store paths use POSIX separators',
    );
  }
  if (raw !== raw.trim()) {
    throw new InvalidPathError(raw, 'leading or trailing whitespace');
  }
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    throw new InvalidPathError(raw, 'control character');
  }

  const segments: string[] = [];
  for (const segment of raw.split('/')) {
    if (segment === '' || segment === '.') continue; // collapse "a//b" and "a/./b"
    if (segment === '..') {
      throw new InvalidPathError(raw, '".." traversal segment');
    }
    segments.push(segment);
  }
  if (segments.length === 0) {
    throw new InvalidPathError(raw, 'empty after normalization');
  }
  return segments.join('/');
}
