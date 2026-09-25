/**
 * Minimal protobuf wire-format decoder for Apple Notes' note bodies — the
 * gzip/zlib-compressed protobuf blobs stored in `ZICNOTEDATA.ZDATA`
 * (`com.apple.notes.ICNote`).
 *
 * Field numbers follow the community-documented schema (threeplanetssoftware
 * apple_cloud_notes_parser `proto/notestore.proto` and dunhamsteve notesutils
 * `notes.md`, which agree on the wire layout):
 *
 *   root:       field 2 -> version/document message
 *     field 3   -> note message
 *       field 2 -> note_text (string; the attribute runs partition it)
 *       field 5 -> AttributeRun (repeated)
 *         1 length, 2 ParagraphStyle {1 style, 4 indent, 5 Todo {1 uuid,
 *         2 done}}, 5 fontHints (1 bold, 2 italic), 6 underline,
 *         7 strikethrough, 9 link, 12 AttachmentInfo {1 id, 2 uti}
 *
 * Unknown fields are skipped, so the decoder keeps working as Apple adds
 * fields. Only the documented subset is surfaced.
 */

import { gunzipSync, inflateSync } from 'node:zlib'

/** A single protobuf field value: a varint or a length-delimited byte string. */
export type PbValue =
  | { kind: 'varint'; value: number }
  | { kind: 'bytes'; value: Uint8Array }

/** Decoded message: field number -> values in wire order (usually one). */
export type PbMessage = Map<number, PbValue[]>

export class ProtobufError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProtobufError'
  }
}

function readVarint(data: Uint8Array, pos: number): [bigint, number] {
  let result = 0n
  let shift = 0n
  while (pos < data.length) {
    const byte = data[pos]
    if (byte === undefined) throw new ProtobufError('truncated varint')
    pos += 1
    result |= BigInt(byte & 0x7f) << shift
    if (byte < 0x80) return [result, pos]
    shift += 7n
    if (shift > 63n) throw new ProtobufError('varint exceeds 64 bits')
  }
  throw new ProtobufError('truncated varint')
}

function toSafeNumber(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new ProtobufError(`${what} exceeds safe integer range`)
  }
  return Number(value)
}

function readBytes(data: Uint8Array, pos: number): [Uint8Array, number] {
  const [length, afterLength] = readVarint(data, pos)
  const len = toSafeNumber(length, 'length-delimited field size')
  const end = afterLength + len
  if (end > data.length) throw new ProtobufError('length-delimited field overruns buffer')
  return [data.subarray(afterLength, end), end]
}

/** Decode one protobuf message into its fields; unknown wire types are skipped. */
export function parseMessage(data: Uint8Array): PbMessage {
  const fields: PbMessage = new Map()
  let pos = 0
  while (pos < data.length) {
    const [key, afterKey] = readVarint(data, pos)
    pos = afterKey
    const fieldNumber = toSafeNumber(key >> 3n, 'field number')
    const wireType = toSafeNumber(key & 7n, 'wire type')
    if (fieldNumber === 0) throw new ProtobufError('invalid field number 0')
    if (wireType === 0) {
      const [value, after] = readVarint(data, pos)
      pos = after
      push(fields, fieldNumber, { kind: 'varint', value: toSafeNumber(value, 'varint value') })
    } else if (wireType === 1) {
      if (pos + 8 > data.length) throw new ProtobufError('truncated 64-bit field')
      push(fields, fieldNumber, { kind: 'bytes', value: data.subarray(pos, pos + 8) })
      pos += 8
    } else if (wireType === 2) {
      const [value, after] = readBytes(data, pos)
      pos = after
      push(fields, fieldNumber, { kind: 'bytes', value })
    } else if (wireType === 5) {
      if (pos + 4 > data.length) throw new ProtobufError('truncated 32-bit field')
      push(fields, fieldNumber, { kind: 'bytes', value: data.subarray(pos, pos + 4) })
      pos += 4
    } else {
      // Wire types 3/4 (groups) and anything else: not in any documented
      // Apple Notes message — fail loudly so the note is reported skipped
      // instead of silently misparsed.
      throw new ProtobufError(`unsupported wire type ${wireType} (field ${fieldNumber})`)
    }
  }
  return fields
}

function push(fields: PbMessage, fieldNumber: number, value: PbValue): void {
  const existing = fields.get(fieldNumber)
  if (existing === undefined) fields.set(fieldNumber, [value])
  else existing.push(value)
}

export function bytesOf(fields: PbMessage, fieldNumber: number): Uint8Array | null {
  const value = fields.get(fieldNumber)?.[0]
  return value?.kind === 'bytes' ? value.value : null
}

export function messageOf(fields: PbMessage, fieldNumber: number): PbMessage | null {
  const value = fields.get(fieldNumber)?.[0]
  return value?.kind === 'bytes' ? parseMessage(value.value) : null
}

export function messagesOf(fields: PbMessage, fieldNumber: number): PbMessage[] {
  const values = fields.get(fieldNumber) ?? []
  const out: PbMessage[] = []
  for (const value of values) {
    if (value.kind === 'bytes') out.push(parseMessage(value.value))
  }
  return out
}

export function varintOf(fields: PbMessage, fieldNumber: number): number | null {
  const value = fields.get(fieldNumber)?.[0]
  return value?.kind === 'varint' ? value.value : null
}

// ---------------------------------------------------------------------------
// ICNote field extraction (documented subset)
// ---------------------------------------------------------------------------

/** Paragraph styles documented by notesutils notes.md §Notes. */
export const ParagraphStyle = {
  TITLE: 0,
  HEADING: 1,
  MONOSPACED: 4,
  DOT_ITEM: 100,
  DASH_ITEM: 101,
  NUMBERED_ITEM: 102,
  TODO_ITEM: 103,
} as const

export interface AppleAttachment {
  identifier: string
  uti: string | null
}

export interface AppleRun {
  /** Number of characters of note_text this run covers. */
  length: number
  /** ParagraphStyle.style (null when the run carries no paragraph style). */
  style: number | null
  indent: number
  /** Checklist state from ParagraphStyle.todo.done; null when not a todo. */
  todoDone: boolean | null
  /** Non-zero when the paragraph is a block quote (ParagraphStyle field 8). */
  blockQuote: boolean
  fontHints: number
  strikethrough: boolean
  link: string | null
  attachment: AppleAttachment | null
}

export interface AppleNoteBody {
  text: string
  runs: AppleRun[]
}

function inflateBlob(zdata: Uint8Array): Uint8Array {
  // Ciofeca documents gzip; notesutils decompresses with wbits=47 (zlib or
  // gzip auto). Match on the two-byte magic: gzip starts 1f 8b, zlib starts 78.
  if (zdata[0] === 0x1f && zdata[1] === 0x8b) {
    return new Uint8Array(gunzipSync(Buffer.from(zdata)))
  }
  return new Uint8Array(inflateSync(Buffer.from(zdata)))
}

/**
 * Decode one `ZICNOTEDATA.ZDATA` blob into the note text plus its attribute
 * runs. Throws (ProtobufError or zlib errors) on undecodable data — callers
 * report the note as skipped instead of failing the import.
 */
export function decodeNoteBody(zdata: Uint8Array): AppleNoteBody {
  const root = parseMessage(inflateBlob(zdata))
  // root[2] -> version/document message; its field 3 -> the note/String
  // message. Take the first version that carries a field-3 child.
  for (const version of root.get(2) ?? []) {
    if (version.kind !== 'bytes') continue
    const document = parseMessage(version.value)
    const note = document.get(3)?.[0]
    if (note?.kind !== 'bytes') continue
    return parseNoteMessage(parseMessage(note.value))
  }
  throw new ProtobufError('no note message found in blob')
}

function parseNoteMessage(note: PbMessage): AppleNoteBody {
  const textBytes = bytesOf(note, 2)
  if (textBytes === null) throw new ProtobufError('note message has no text field')
  const text = new TextDecoder('utf-8', { fatal: false }).decode(textBytes)
  const runs: AppleRun[] = messagesOf(note, 5).map(parseAttributeRun)
  return { text, runs }
}

function parseAttributeRun(fields: PbMessage): AppleRun {
  const length = varintOf(fields, 1) ?? 0
  let style: number | null = null
  let indent = 0
  let todoDone: boolean | null = null
  let blockQuote = false
  const paragraphStyle = messageOf(fields, 2)
  if (paragraphStyle !== null) {
    style = varintOf(paragraphStyle, 1)
    indent = varintOf(paragraphStyle, 4) ?? 0
    blockQuote = (varintOf(paragraphStyle, 8) ?? 0) !== 0
    const todo = messageOf(paragraphStyle, 5)
    if (todo !== null) todoDone = (varintOf(todo, 2) ?? 0) !== 0
  }
  const attachmentField = messageOf(fields, 12)
  const attachment =
    attachmentField === null
      ? null
      : {
          identifier: decodeString(bytesOf(attachmentField, 1)),
          uti: decodeStringOrNull(bytesOf(attachmentField, 2)),
        }
  return {
    length,
    style,
    indent,
    todoDone,
    blockQuote,
    fontHints: varintOf(fields, 5) ?? 0,
    strikethrough: (varintOf(fields, 7) ?? 0) !== 0,
    link: decodeStringOrNull(bytesOf(fields, 9)),
    attachment,
  }
}

function decodeString(bytes: Uint8Array | null): string {
  return bytes === null ? '' : new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

function decodeStringOrNull(bytes: Uint8Array | null): string | null {
  if (bytes === null || bytes.length === 0) return null
  return decodeString(bytes)
}
