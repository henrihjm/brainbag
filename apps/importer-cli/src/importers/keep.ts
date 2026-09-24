/**
 * `brainbag-import import keep` — Google Keep Takeout source (spec
 * art_nax4Okr5, §Per-source behavior "Google Keep Takeout"; format facts
 * art_hoySWTXq §Q3.3).
 *
 * A Takeout zip holds `Takeout/Keep/<name>.json` + `<name>.html` pairs, a
 * `LABELS.txt`, and attachment files beside them. Each JSON becomes one note:
 * labels → tags, µs timestamps → ISO `created`/`modified`, checklists →
 * `- [ ]`/`- [x]` task lines, attachments → `- [attachment]` observation lines
 * (binaries are never copied — v1 non-goal). Trashed notes are skipped unless
 * `--include-trashed`. HTML mirrors, LABELS.txt, and attachments are skipped
 * and reported with counts.
 */
import { ImportCliError } from '../errors.js'
import { classifyTargets, executeNativePlan, type NoteDraft } from '../executor.js'
import {
  buildFrontmatter,
  capTitle,
  dropFirstNonEmptyLine,
  firstNonEmptyLine,
  sanitizeSegment,
} from '../frontmatter.js'
import { assertZipSource, openZip, type ZipEntry } from '../zip.js'
import type {
  Importer,
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ProgressSink,
  SkippedItem,
  SourceRef,
} from '../types.js'

const KEEP_DIR = /^takeout\/keep\//i
const DEFAULT_FOLDER = 'keep'
const DEFAULT_MAX_UNCOMPRESSED_BYTES = 1024 ** 3 // 1 GiB
const DEFAULT_MAX_ENTRIES = 100_000
const fatalUtf8 = new TextDecoder('utf-8', { fatal: true })

export interface KeepImporterOptions {
  /** Total uncompressed size of the Keep JSON entries, checked before any read. */
  maxUncompressedBytes?: number
  /** Maximum central-directory entries in the archive (zip-bomb guard). */
  maxEntries?: number
}

export function createKeepImporter(options: KeepImporterOptions = {}): Importer {
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
  return {
    source: 'keep',
    async plan(_input: SourceRef, opts: ImportOptions): Promise<ImportPlan> {
      await assertZipSource(opts.sourcePath)
      const zip = await openZip(opts.sourcePath, { maxEntries })
      try {
        const noteEntries: ZipEntry[] = []
        const skipped: SkippedItem[] = []
        let htmlMirrors = 0
        let attachments = 0
        for (const entry of zip.entries) {
          if (entry.isDir) continue
          if (!KEEP_DIR.test(entry.name)) {
            skipped.push({ sourceItem: entry.name, reason: 'outside Takeout/Keep/' })
            continue
          }
          if (/\.json$/i.test(entry.name)) {
            noteEntries.push(entry)
          } else if (/\.html?$/i.test(entry.name)) {
            htmlMirrors += 1
          } else if (/(^|\/)labels\.txt$/i.test(entry.name)) {
            skipped.push({
              sourceItem: entry.name,
              reason: 'labels file (labels are read from the note JSON)',
            })
          } else {
            attachments += 1
          }
        }
        if (htmlMirrors > 0) {
          skipped.push({
            sourceItem: 'Takeout/Keep HTML mirrors',
            reason: `${htmlMirrors} file(s) skipped (HTML previews of the notes)`,
          })
        }
        if (attachments > 0) {
          skipped.push({
            sourceItem: 'Takeout/Keep attachments',
            reason: `${attachments} file(s) skipped (binary attachments are not imported)`,
          })
        }
        if (noteEntries.length === 0) {
          throw new ImportCliError(
            `no Google Keep notes in ${opts.sourcePath} (expected Takeout/Keep/*.json)`,
            1,
            { hint: 'if Keep was not selected in the export, re-run Google Takeout with Keep checked' },
          )
        }

        // Cap check over central-directory metadata — before anything is extracted.
        const totalBytes = noteEntries.reduce((sum, e) => sum + e.uncompressedSize, 0)
        if (totalBytes > maxUncompressedBytes) {
          throw new ImportCliError(
            `archive holds ${mib(totalBytes)} of Keep notes across ${noteEntries.length} entries, over the ${mib(maxUncompressedBytes)} cap — nothing was extracted`,
            1,
          )
        }

        const folder = opts.folder ?? DEFAULT_FOLDER
        const drafts: NoteDraft[] = []
        const usedNames = new Set<string>()
        for (const entry of noteEntries) {
          const bytes = await zip.read(entry)
          const note = parseKeepNote(bytes, entry.name)
          if (note.isTrashed === true && opts.includeTrashed !== true) {
            skipped.push({
              sourceItem: entry.name,
              reason: 'trashed note (use --include-trashed to import it)',
            })
            continue
          }
          const resolved = keepNoteTitle(note)
          drafts.push({
            sourceItem: entry.name,
            targetPath: uniqueTarget(folder, resolved.title, usedNames),
            content: renderKeepNote(note, resolved),
          })
        }

        const notes = await classifyTargets(opts.storePath, drafts, opts.overwrite)
        return { source: 'keep', notes, skipped }
      } finally {
        await zip.close()
      }
    },
    async run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink): Promise<ImportRunResult> {
      return executeNativePlan(plan, opts, on)
    },
  }
}

/** A loosely-typed Keep note JSON: everything optional, validated at use. */
interface KeepNote {
  isTrashed?: unknown
  title?: unknown
  textContent?: unknown
  labels?: unknown
  listContent?: unknown
  attachments?: unknown
  createdTimestampUsec?: unknown
  userEditedTimestampUsec?: unknown
}

function parseKeepNote(bytes: Buffer, entryName: string): KeepNote {
  let text: string
  try {
    text = fatalUtf8.decode(bytes)
  } catch {
    throw new ImportCliError(`entry '${entryName}' is not valid UTF-8 — nothing was written`, 1)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (cause) {
    throw new ImportCliError(
      `malformed JSON in entry '${entryName}': ${String(cause)}`,
      1,
      { cause },
    )
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ImportCliError(`entry '${entryName}' is not a Keep note object`, 1)
  }
  return parsed as KeepNote
}

/** Resolve the note title: title field → first text line (dropped from the body) → first checklist item → 'Untitled note'. */
export function keepNoteTitle(note: KeepNote): { title: string; fromFirstTextLine: boolean } {
  const field = asString(note.title)
  if (field !== null) return { title: field, fromFirstTextLine: false }
  const text = asString(note.textContent)
  const firstLine = text === null ? null : firstNonEmptyLine(text)
  if (firstLine !== null) return { title: firstLine, fromFirstTextLine: true }
  const firstItem = firstListItemText(note.listContent)
  if (firstItem !== null) return { title: firstItem, fromFirstTextLine: false }
  return { title: 'Untitled note', fromFirstTextLine: false }
}

function firstListItemText(listContent: unknown): string | null {
  if (!Array.isArray(listContent)) return null
  for (const item of listContent) {
    const text = item !== null && typeof item === 'object' ? asString(item.text) : null
    if (text !== null) return text
  }
  return null
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Convert Keep's µs-since-epoch timestamps to an ISO-8601 UTC string; absent
 * or invalid values yield undefined (the field is omitted from frontmatter).
 */
export function usecToIso(usec: unknown): string | undefined {
  if (typeof usec !== 'number' || !Number.isFinite(usec) || usec <= 0) return undefined
  return new Date(usec / 1000).toISOString()
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    const str = asString(item)
    if (str !== null && !out.includes(str)) out.push(str)
  }
  return out
}

function checklistLines(listContent: unknown): string[] {
  if (!Array.isArray(listContent)) return []
  const lines: string[] = []
  for (const item of listContent) {
    if (item === null || typeof item !== 'object') continue
    const text = asString(item.text)
    if (text === null) continue
    const checked = item.isChecked === true
    lines.push(`- [${checked ? 'x' : ' '}] ${text}`)
  }
  return lines
}

function attachmentLines(attachments: unknown): string[] {
  if (!Array.isArray(attachments)) return []
  const lines: string[] = []
  for (const item of attachments) {
    if (item === null || typeof item !== 'object') continue
    const path = asString(item.path)
    if (path === null) continue
    const mime = asString(item.mimeType)
    const base = path.split('/').pop() ?? path
    lines.push(`- [attachment] ${base}${mime !== null ? ` (${mime})` : ''}`)
  }
  return lines
}

/** The exact Markdown bytes for one Keep note, in the bm note shape. */
function renderKeepNote(note: KeepNote, resolved: { title: string; fromFirstTextLine: boolean }): string {
  const fields: Array<[string, string | string[]]> = [
    ['title', resolved.title],
    ['type', 'note'],
  ]
  const tags = asStringArray(note.labels)
  if (tags.length > 0) fields.push(['tags', tags])
  const created = usecToIso(note.createdTimestampUsec)
  if (created !== undefined) fields.push(['created', created])
  const modified = usecToIso(note.userEditedTimestampUsec)
  if (modified !== undefined) fields.push(['modified', modified])

  const body: string[] = []
  const text = typeof note.textContent === 'string' ? note.textContent : ''
  const textBody = resolved.fromFirstTextLine ? dropFirstNonEmptyLine(text) : text.trim()
  if (textBody.length > 0) body.push(textBody)
  const checklist = checklistLines(note.listContent)
  if (checklist.length > 0) body.push(checklist.join('\n'))
  const attachments = attachmentLines(note.attachments)
  if (attachments.length > 0) body.push(attachments.join('\n'))

  return `${buildFrontmatter(fields)}# ${resolved.title}\n\n${body.join('\n\n')}\n`
}

/** `<folder>/<Title>.md` with ` (2)`, ` (3)`… suffixes on duplicate titles. */
function uniqueTarget(folder: string, title: string, used: Set<string>): string {
  const base = sanitizeSegment(capTitle(title))
  let candidate = base
  let n = 2
  while (used.has(`${folder}/${candidate}.md`)) {
    candidate = `${base} (${n})`
    n += 1
  }
  const target = `${folder}/${candidate}.md`
  used.add(target)
  return target
}

function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toLocaleString('en-US', { maximumFractionDigits: 1 })} MiB`
}

/** The registered keep importer, with default caps. */
export const keepImporter: Importer = createKeepImporter()
