// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { createHash } from 'node:crypto'

/** sha256 of arbitrary bytes, hex-encoded — a note version's identity. */
export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}
