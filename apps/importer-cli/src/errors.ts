// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { ManifestEntry } from './types.js'

/** Error with a user-actionable message and a process exit code. */
export class ImportCliError extends Error {
  readonly exitCode: number
  readonly hint?: string

  constructor(
    message: string,
    exitCode = 1,
    options: { hint?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause })
    this.name = 'ImportCliError'
    this.exitCode = exitCode
    if (options.hint !== undefined) this.hint = options.hint
  }
}

/**
 * A native import failed mid-write; `entries` are the files fully written so
 * far. The pipeline records them in a manifest before rethrowing, so undo can
 * always clean up after a failed run.
 */
export class PartialImportError extends ImportCliError {
  readonly entries: ManifestEntry[]

  constructor(message: string, entries: ManifestEntry[], cause?: unknown) {
    super(message, 1, { cause })
    this.name = 'PartialImportError'
    this.entries = entries
  }
}

/** Uniform message for an unknown thrown value (Error, string, anything else). */
export function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
