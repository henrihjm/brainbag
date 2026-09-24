/**
 * Minimal deterministic zip writer for tests: stored (uncompressed) entries
 * by default with optional deflate, correct CRC-32s, classic or ZIP64 sizes
 * as needed. Tests control entry names and bytes exactly, so malformed cases
 * (path traversal, non-UTF-8 content, oversize entries) can be produced
 * without adding a dependency.
 */
import { deflateRawSync } from 'node:zlib'

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(data: Buffer): number {
  let c = 0xffffffff
  for (const byte of data) {
    const idx = (c ^ byte) & 0xff
    // The index is masked to 0..255 and the table has exactly 256 slots.
    c = (CRC_TABLE[idx] as number) ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

export interface ZipInputEntry {
  name: string
  data: Buffer | string
  /** Force the deflate method (default: stored). */
  deflate?: boolean
}

/** Build a zip from the given entries. */
export function buildZip(entries: ZipInputEntry[]): Buffer {
  type Built = { name: string; method: number; crc: number; compressedSize: number; size: number; data: Buffer }
  const built: Built[] = []
  for (const entry of entries) {
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8')
    const useDeflate = entry.deflate === true
    const data = useDeflate ? deflateRawSync(raw, { level: 9 }) : raw
    built.push({
      name: entry.name,
      method: useDeflate ? 8 : 0,
      crc: crc32(raw),
      compressedSize: data.length,
      size: raw.length,
      data,
    })
  }

  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  const dosTime = 0
  const dosDate = 0x5b60 // arbitrary fixed date; contents matter, not the stamp

  for (const item of built) {
    const nameBytes = Buffer.from(item.name, 'utf8')
    const zip64 = item.size >= 0xffffffff || item.compressedSize >= 0xffffffff
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(zip64 ? 45 : 20, 4) // version needed
    local.writeUInt16LE(0, 6) // flags
    local.writeUInt16LE(item.method, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(item.crc, 14)
    local.writeUInt32LE(zip64 ? 0xffffffff : item.compressedSize, 18)
    local.writeUInt32LE(zip64 ? 0xffffffff : item.size, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBytes, item.data)

    const madeBy = Buffer.alloc(4)
    madeBy.writeUInt16LE(zip64 ? 45 : 20, 0)
    madeBy.writeUInt16LE(zip64 ? 45 : 20, 2)
    const centralFixed = Buffer.alloc(46)
    centralFixed.writeUInt32LE(0x02014b50, 0)
    madeBy.copy(centralFixed, 4)
    centralFixed.writeUInt16LE(zip64 ? 45 : 20, 6) // version needed
    centralFixed.writeUInt16LE(0, 8) // flags
    centralFixed.writeUInt16LE(item.method, 10)
    centralFixed.writeUInt16LE(dosTime, 12)
    centralFixed.writeUInt16LE(dosDate, 14)
    centralFixed.writeUInt32LE(item.crc, 16)
    centralFixed.writeUInt32LE(zip64 ? 0xffffffff : item.compressedSize, 20)
    centralFixed.writeUInt32LE(zip64 ? 0xffffffff : item.size, 24)
    centralFixed.writeUInt16LE(nameBytes.length, 28)
    centralFixed.writeUInt16LE(zip64 ? 20 : 0, 30) // extra length
    centralFixed.writeUInt16LE(0, 32) // comment
    centralFixed.writeUInt16LE(0, 34) // disk
    centralFixed.writeUInt16LE(0, 36) // internal attrs
    centralFixed.writeUInt32LE(0, 38) // external attrs
    centralFixed.writeUInt32LE(zip64 ? 0xffffffff : offset, 42)
    const extra = zip64
      ? (() => {
          const e = Buffer.alloc(20)
          e.writeUInt16LE(0x0001, 0)
          e.writeUInt16LE(16, 2)
          e.writeBigUInt64LE(BigInt(item.size), 4)
          e.writeBigUInt64LE(BigInt(item.compressedSize), 12)
          return e
        })()
      : Buffer.alloc(0)
    central.push(centralFixed, nameBytes, extra)

    offset += local.length + nameBytes.length + item.data.length
  }

  const centralBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(built.length, 8)
  eocd.writeUInt16LE(built.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...chunks, centralBuf, eocd])
}
