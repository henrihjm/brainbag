import { createHash } from 'node:crypto'

/** sha256 of arbitrary bytes, hex-encoded — a note version's identity. */
export function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}
