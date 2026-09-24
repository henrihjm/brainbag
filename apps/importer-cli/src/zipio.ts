import { unzipSync } from 'fflate'
import { describeError, ImportCliError } from './errors.js'

/** One decompressed zip entry: name as stored (with `/` separators) + bytes. */
export interface ZipEntry {
  name: string
  data: Uint8Array
}

export interface ZipCaps {
  maxEntries: number
  maxEntryBytes: number
  maxTotalBytes: number
}

/**
 * Extraction guards so a hostile or corrupt archive fails with a message
 * instead of exhausting memory (same spirit as the md-zip contract's caps:
 * checked against the central directory before entries are decompressed).
 */
export const DEFAULT_ZIP_CAPS: ZipCaps = {
  maxEntries: 50_000,
  maxEntryBytes: 1024 ** 3, // 1 GiB per entry
  maxTotalBytes: 1024 ** 3, // 1 GiB uncompressed total
}

/**
 * Read a zip from memory into entries. Directory entries (trailing `/`) are
 * structural and dropped; every name and byte is exactly as stored — callers
 * own path safety and decoding.
 */
export function readZipEntries(
  buffer: Uint8Array,
  errorContext: string,
  caps: ZipCaps = DEFAULT_ZIP_CAPS,
): ZipEntry[] {
  let unzipped: Record<string, Uint8Array>
  try {
    let seenCount = 0
    let seenBytes = 0
    unzipped = unzipSync(buffer, {
      filter: (file) => {
        seenCount += 1
        if (seenCount > caps.maxEntries) {
          throw new ImportCliError(
            `${errorContext}: over the ${caps.maxEntries}-entry cap — refusing to extract`,
          )
        }
        seenBytes += file.originalSize
        if (seenBytes > caps.maxTotalBytes) {
          throw new ImportCliError(
            `${errorContext}: over the ${caps.maxTotalBytes}-byte uncompressed cap — refusing to extract`,
          )
        }
        if (file.originalSize > caps.maxEntryBytes) {
          throw new ImportCliError(
            `${errorContext}: entry '${file.name}' is ${file.originalSize} bytes, over the ${caps.maxEntryBytes}-byte per-entry cap`,
          )
        }
        return true
      },
    })
  } catch (cause) {
    if (cause instanceof ImportCliError) throw cause
    throw new ImportCliError(`${errorContext} is not a readable zip archive: ${describeError(cause)}`, 1, {
      cause,
    })
  }
  const entries: ZipEntry[] = []
  for (const [name, data] of Object.entries(unzipped)) {
    if (name.endsWith('/')) continue
    entries.push({ name, data })
  }
  return entries
}
