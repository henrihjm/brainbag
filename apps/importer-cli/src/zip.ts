/**
 * Minimal read-only ZIP reader (spec art_nax4Okr5: md-zip and Keep Takeout
 * sources are `.zip` archives; caps must be checked before extraction).
 *
 * Design, and why not a library: the package has zero runtime dependencies,
 * and the spec's caps ("uncompressed-size and entry-count caps checked before
 * extraction") need central-directory metadata before any decompression. This
 * reader walks the central directory with positioned reads — a multi-gigabyte
 * Takeout never loads into memory; only the entries an importer actually
 * reads are inflated (via Node's own zlib). Stored (method 0) and deflate
 * (method 8) are supported, including zip64 records; anything else errors
 * with the entry named.
 */
import { inflateRawSync } from 'node:zlib'
import { open, stat, type FileHandle } from 'node:fs/promises'
import { ImportCliError } from './errors.js'

const EOCD_SIG = 0x06054b50
const EOCD64_LOCATOR_SIG = 0x07064b50
const EOCD64_SIG = 0x06064b50
const CDE_SIG = 0x02014b50
const LFH_SIG = 0x04034b50
const ZIP64_EXTRA_ID = 0x0001

const EOCD_FIXED = 22
const EOCD64_LOCATOR_FIXED = 20
const EOCD64_FIXED = 56
const CDE_FIXED = 46
const LFH_FIXED = 30
const MAX_EOCD_COMMENT = 65_535
const METHOD_STORED = 0
const METHOD_DEFLATED = 8
const FLAG_ENCRYPTED = 0x0001
const FLAG_UTF8 = 0x0800

/** Archive-level cap: maximum number of central-directory entries (zip-bomb guard). */
export interface ZipCaps {
  maxEntries?: number
}

const DEFAULT_MAX_ENTRIES = 100_000

export interface ZipEntry {
  /** Decoded entry name, `/`-separated, no leading slash. */
  name: string
  isDir: boolean
  method: number
  flags: number
  compressedSize: number
  uncompressedSize: number
  localOffset: number
}

export interface ZipReader {
  entries: ZipEntry[]
  /** Inflate one entry's bytes; rejects with a clear error on corrupt data. */
  read(entry: ZipEntry): Promise<Buffer>
  close(): Promise<void>
}

/** Reject a source path that is not a readable zip file, with an actionable message. */
export async function assertZipSource(sourcePath: string): Promise<void> {
  const stat = await statOrNull(sourcePath)
  if (stat === null) {
    throw new ImportCliError(`source not found: ${sourcePath}`, 1)
  }
  if (!stat.isFile()) {
    throw new ImportCliError(
      `'${sourcePath}' is a directory — this source takes a .zip archive`,
      1,
    )
  }
}

/**
 * Open an archive: parse the central directory (enforcing the entry-count cap)
 * and return a reader. No entry data is decompressed here — that happens in
 * `read()`, after callers have checked their own uncompressed-size caps
 * against `entry.uncompressedSize` metadata.
 */
export async function openZip(file: string, caps: ZipCaps = {}): Promise<ZipReader> {
  const maxEntries = caps.maxEntries ?? DEFAULT_MAX_ENTRIES
  const handle = await open(file, 'r')
  let constructed = false
  try {
    const entries = await readCentralDirectory(handle, file, maxEntries)
    constructed = true
    return {
      entries,
      read: (entry) => readEntry(handle, file, entry),
      close: () => handle.close(),
    }
  } finally {
    if (!constructed) {
      // Construction failed: the handle is ours alone, close it before throwing.
      await handle.close().catch(() => {})
    }
  }
}

async function readCentralDirectory(
  handle: FileHandle,
  file: string,
  maxEntries: number,
): Promise<ZipEntry[]> {
  const size = (await handle.stat()).size
  const tailStart = Math.max(0, size - (EOCD_FIXED + MAX_EOCD_COMMENT))
  const tail = await readAt(handle, size - tailStart, tailStart)

  const eocdRel = findEocd(tail)
  if (eocdRel < 0) {
    throw new ImportCliError(`${file} is not a zip archive (no end-of-central-directory record)`, 1)
  }
  const eocd = tail.subarray(eocdRel)
  if (eocd.readUInt16LE(4) !== 0 || eocd.readUInt16LE(6) !== 0) {
    throw new ImportCliError(`${file} spans multiple disks — multi-disk archives are not supported`, 1)
  }

  let totalEntries = eocd.readUInt16LE(10)
  let cdSize = eocd.readUInt32LE(12)
  let cdOffset = eocd.readUInt32LE(16)

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    // zip64: the real values live in the zip64 EOCD, found via its locator.
    if (eocdRel < EOCD64_LOCATOR_FIXED) {
      throw new ImportCliError(`${file} declares zip64 but has no zip64 end-of-central-directory locator`, 1)
    }
    const locator = tail.subarray(eocdRel - EOCD64_LOCATOR_FIXED)
    if (locator.readUInt32LE(0) !== EOCD64_LOCATOR_SIG) {
      throw new ImportCliError(`${file} declares zip64 but has no zip64 end-of-central-directory locator`, 1)
    }
    if (locator.readUInt32LE(16) === 0) {
      throw new ImportCliError(`${file} spans multiple disks — multi-disk archives are not supported`, 1)
    }
    const eocd64Offset = u64ToNumber(locator, 8, file)
    const eocd64 = await readAt(handle, EOCD64_FIXED, eocd64Offset)
    if (eocd64.readUInt32LE(0) !== EOCD64_SIG) {
      throw new ImportCliError(`${file} has a corrupt zip64 end-of-central-directory record`, 1)
    }
    if (eocd64.readUInt32LE(16) !== 0 || eocd64.readUInt32LE(20) !== 0) {
      throw new ImportCliError(`${file} spans multiple disks — multi-disk archives are not supported`, 1)
    }
    totalEntries = u64ToNumber(eocd64, 32, file)
    cdSize = u64ToNumber(eocd64, 40, file)
    cdOffset = u64ToNumber(eocd64, 48, file)
  }

  if (totalEntries > maxEntries) {
    throw new ImportCliError(
      `${file} holds ${totalEntries.toLocaleString('en-US')} entries, over the ${maxEntries.toLocaleString('en-US')}-entry cap — nothing was extracted`,
      1,
    )
  }

  const entries: ZipEntry[] = []
  let cursor = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    const fixed = await readAt(handle, CDE_FIXED, cursor)
    if (fixed.readUInt32LE(0) !== CDE_SIG) {
      throw new ImportCliError(`${file} has a corrupt central directory (entry ${i})`, 1)
    }
    const flags = fixed.readUInt16LE(8)
    const method = fixed.readUInt16LE(10)
    let compressedSize = fixed.readUInt32LE(20)
    let uncompressedSize = fixed.readUInt32LE(24)
    const nameLen = fixed.readUInt16LE(28)
    const extraLen = fixed.readUInt16LE(30)
    const commentLen = fixed.readUInt16LE(32)
    let localOffset = fixed.readUInt32LE(42)

    const rest = await readAt(handle, nameLen + extraLen + commentLen, cursor + CDE_FIXED)
    const nameBytes = rest.subarray(0, nameLen)
    const extra = rest.subarray(nameLen, nameLen + extraLen)

    // zip64 extra field: sizes/offset whose 32-bit CD slots overflowed.
    if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localOffset === 0xffffffff) {
      const zip64 = parseZip64Extra(extra)
      if (zip64 === null) {
        throw new ImportCliError(`${file} entry ${i} declares zip64 sizes without a zip64 extra field`, 1)
      }
      if (uncompressedSize === 0xffffffff) uncompressedSize = zip64.uncompressedSize
      if (compressedSize === 0xffffffff) compressedSize = zip64.compressedSize
      if (localOffset === 0xffffffff) localOffset = zip64.localOffset
    }

    entries.push({
      name: decodeName(nameBytes, flags),
      isDir: nameBytes[nameLen - 1] === 0x2f, // trailing '/'
      method,
      flags,
      compressedSize,
      uncompressedSize,
      localOffset,
    })
    cursor += CDE_FIXED + nameLen + extraLen + commentLen
  }
  return entries
}

/** Scan backwards for the EOCD; a candidate must make its comment reach the buffer's end. */
function findEocd(tail: Buffer): number {
  for (let pos = tail.length - EOCD_FIXED; pos >= 0; pos--) {
    if (tail.readUInt32LE(pos) !== EOCD_SIG) continue
    const commentLen = tail.readUInt16LE(pos + 20)
    if (pos + EOCD_FIXED + commentLen === tail.length) return pos
  }
  return -1
}

interface Zip64Extra {
  uncompressedSize: number
  compressedSize: number
  localOffset: number
}

/** Walk extra fields for the zip64 record; only present fields are meaningful. */
function parseZip64Extra(extra: Buffer): Zip64Extra | null {
  let off = 0
  while (off + 4 <= extra.length) {
    const id = extra.readUInt16LE(off)
    const size = extra.readUInt16LE(off + 2)
    if (id !== ZIP64_EXTRA_ID) {
      off += 4 + size
      continue
    }
    // Fixed field order (APPNOTE 1024.1): original size, compressed size, offset, disk.
    let cursor = off + 4
    const read64 = (): number => {
      const value = u64ToNumber(extra, cursor, 'zip64 extra field')
      cursor += 8
      return value
    }
    const uncompressedSize = read64()
    const compressedSize = read64()
    const localOffset = read64()
    return { uncompressedSize, compressedSize, localOffset }
  }
  return null
}

async function readEntry(handle: FileHandle, file: string, entry: ZipEntry): Promise<Buffer> {
  if (entry.flags & FLAG_ENCRYPTED) {
    throw new ImportCliError(`entry '${entry.name}' is password-protected — unsupported`, 1)
  }
  if (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATED) {
    throw new ImportCliError(
      `entry '${entry.name}' uses unsupported compression method ${entry.method}`,
      1,
    )
  }
  const lfh = await readAt(handle, LFH_FIXED, entry.localOffset)
  if (lfh.readUInt32LE(0) !== LFH_SIG) {
    throw new ImportCliError(`${file} has a corrupt local header for entry '${entry.name}'`, 1)
  }
  const dataStart = entry.localOffset + LFH_FIXED + lfh.readUInt16LE(26) + lfh.readUInt16LE(28)
  const raw = await readAt(handle, entry.compressedSize, dataStart)

  if (entry.method === METHOD_STORED) {
    return expectSize(raw, entry, file)
  }
  let inflated: Buffer
  try {
    inflated = inflateRawSync(raw)
  } catch (cause) {
    throw new ImportCliError(
      `entry '${entry.name}' has a corrupt deflate stream: ${String(cause)}`,
      1,
      { cause },
    )
  }
  return expectSize(inflated, entry, file)
}

function expectSize(data: Buffer, entry: ZipEntry, file: string): Buffer {
  if (data.length !== entry.uncompressedSize) {
    throw new ImportCliError(
      `entry '${entry.name}' in ${file} is corrupt (size mismatch: got ${data.length}, declared ${entry.uncompressedSize})`,
      1,
    )
  }
  return data
}

function decodeName(nameBytes: Buffer, flags: number): string {
  if (flags & FLAG_UTF8) return nameBytes.toString('utf8')
  // Legacy archives may use a platform codepage; UTF-8 first, latin1 as the
  // mojibake-free fallback when the bytes are not valid UTF-8.
  const asUtf8 = nameBytes.toString('utf8')
  return asUtf8.includes('\uFFFD') ? nameBytes.toString('latin1') : asUtf8
}

/** Positioned read of exactly `length` bytes starting at `position`. */
async function readAt(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length)
  let read = 0
  while (read < length) {
    const { bytesRead } = await handle.read(buffer, read, length - read, position + read)
    if (bytesRead === 0) break
    read += bytesRead
  }
  if (read !== length) {
    throw new ImportCliError(`unexpected end of archive at byte ${position + read}`, 1)
  }
  return buffer
}

function u64ToNumber(buffer: Buffer, offset: number, what: string): number {
  const value = buffer.readBigUInt64LE(offset)
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ImportCliError(`${what} is too large to read`, 1)
  }
  return Number(value)
}

async function statOrNull(path: string): Promise<import('node:fs').Stats | null> {
  try {
    return await stat(path)
  } catch {
    return null
  }
}
