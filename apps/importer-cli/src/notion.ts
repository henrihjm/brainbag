import { readFile } from 'node:fs/promises'
import { describeError, ImportCliError } from './errors.js'
import { classifyTargets, executeNativePlan, type NoteDraft } from './executor.js'
import { readZipEntries, type ZipEntry } from './zipio.js'
import type {
  Importer,
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ProgressSink,
  SkippedItem,
  SourceRef,
} from './types.js'

/**
 * Notion appends a space + 32 lowercase hex id before the extension of every
 * exported file and folder ("Factoring c3abd99c1aa8…c5c8a.md" — research
 * art_hoySWTXq §Q3.2). Lowercase only: a title that genuinely ends in an
 * uppercase hex token is not a Notion id and must survive the import.
 */
const NOTION_ID_SUFFIX = / [0-9a-f]{32}$/

const MARKDOWN_EXT = /\.md$/i
const CSV_EXT = /\.csv$/i
const ZIP_EXT = /\.zip$/i

/** Control characters have no place in note paths; they are replaced with spaces. */
const CONTROL_CHARS = /\p{Cc}/gu

export function stripNotionIdSuffix(name: string): string {
  return name.replace(NOTION_ID_SUFFIX, '')
}

/** macOS re-zip noise (AppleDouble resources, Finder metadata) — never user content. */
function isNoiseEntry(name: string): boolean {
  const base = name.split('/').at(-1) ?? ''
  return name.startsWith('__MACOSX/') || name.includes('/__MACOSX/') || base.startsWith('._') || base === '.DS_Store'
}

function stripExtension(name: string): string {
  return name.replace(MARKDOWN_EXT, '')
}

/** How many pages an export split into; part names are `Part-N.zip`. */
function isPartArchive(name: string): boolean {
  return /Part-\d+\.zip$/i.test(name)
}

interface CleanedPage {
  dirs: string[]
  title: string
}

type CleanResult = { ok: true; cleaned: CleanedPage } | { ok: false; reason: string }

/**
 * Turn a zip entry name into store-relative directory segments + note title:
 * suffixes are stripped per segment, and anything that could not name a file
 * on the store's filesystem (empty, `.`/`..`, control characters — after
 * cleaning) is refused with a reason instead of guessed at.
 */
export function cleanPageName(entryName: string): CleanResult {
  // Tolerate zip writers that used `\` despite the spec mandating `/`.
  const segments = entryName.split('\\').join('/').split('/')
  const fileName = segments.at(-1)
  if (fileName === undefined || fileName.length === 0) {
    return { ok: false, reason: `entry name '${entryName}' has no file name` }
  }
  const dirs: string[] = []
  for (const segment of segments.slice(0, -1)) {
    const cleaned = stripNotionIdSuffix(segment).replace(CONTROL_CHARS, ' ')
    if (cleaned === '' || cleaned === '.' || cleaned === '..') {
      return { ok: false, reason: `unsafe folder name in '${entryName}'` }
    }
    dirs.push(cleaned)
  }
  const title = stripNotionIdSuffix(stripExtension(fileName)).replace(CONTROL_CHARS, ' ')
  if (title === '' || title === '.' || title === '..') {
    return { ok: false, reason: `'${entryName}' has an empty title after removing the Notion id suffix` }
  }
  return { ok: true, cleaned: { dirs, title } }
}

interface ExportContent {
  pages: ZipEntry[]
  skipped: Array<{ entry: ZipEntry; reason: string }>
}

// Double-wrapped exports nest the real archive one level down; very large
// workspaces are split across Part-N.zip members. Three levels covers both
// without letting a self-containing archive recurse forever.
const MAX_ARCHIVE_DEPTH = 3

/**
 * Flatten an export zip into importable pages + reported skips. When a level
 * holds no pages and no CSVs but does hold zips, those zips ARE the export
 * (double-wrap / Part-N) and are descended into; when real content sits
 * beside an inner zip, the zip is reported as a skip — content wins.
 */
function flattenExport(buffer: Uint8Array, errorContext: string): ExportContent {
  return flattenLevel(readZipEntries(buffer, errorContext), errorContext, 0)
}

function flattenLevel(entries: ZipEntry[], context: string, depth: number): ExportContent {
  const pages: ZipEntry[] = []
  const csvs: ZipEntry[] = []
  const zips: ZipEntry[] = []
  const noise: ZipEntry[] = []
  const others: ZipEntry[] = []
  for (const entry of entries) {
    if (isNoiseEntry(entry.name)) noise.push(entry)
    else if (MARKDOWN_EXT.test(entry.name)) pages.push(entry)
    else if (CSV_EXT.test(entry.name)) csvs.push(entry)
    else if (ZIP_EXT.test(entry.name)) zips.push(entry)
    else others.push(entry)
  }

  if (pages.length === 0 && csvs.length === 0 && zips.length > 0) {
    if (depth >= MAX_ARCHIVE_DEPTH) {
      throw new ImportCliError(
        `${context}: archive nesting is deeper than ${MAX_ARCHIVE_DEPTH} levels — refusing to guess the export layout`,
      )
    }
    const merged: ExportContent = { pages: [], skipped: [] }
    for (const zip of zips) {
      const kind = isPartArchive(zip.name) ? 'part archive' : 'inner archive'
      const innerContext = `${kind} '${zip.name}' in ${context}`
      const inner = flattenLevel(readZipEntries(zip.data, innerContext), innerContext, depth + 1)
      merged.pages.push(...inner.pages)
      merged.skipped.push(...inner.skipped)
    }
    return merged
  }

  if (pages.length === 0 && csvs.length === 0) {
    throw new ImportCliError(`${context} contains no Notion export content — no Markdown pages found`, 1, {
      hint: 'export from Notion → Settings → Export → "Markdown & CSV"; double-wrapped and Part-N.zip exports are unpacked automatically',
    })
  }
  return {
    pages,
    skipped: [
      ...csvs.map((entry) => ({
        entry,
        reason: 'CSV file — Notion database exports are not imported (v1 non-goal)',
      })),
      ...noise.map((entry) => ({ entry, reason: 'archive noise (macOS metadata)' })),
      ...others.map((entry) => ({
        entry,
        reason: 'unsupported file type — not a Markdown page',
      })),
      ...zips.map((entry) => ({
        entry,
        reason: 'inner archive ignored — Markdown pages were found beside it',
      })),
    ],
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true })

function noteMarkdown(title: string, body: string): string {
  const content = body.endsWith('\n') ? body : `${body}\n`
  return `---\ntitle: ${yamlDoubleQuoted(title)}\ntype: note\n---\n\n${content}`
}

/** YAML double-quoted scalar: backslashes and quotes escaped, newlines folded. */
function yamlDoubleQuoted(value: string): string {
  return `"${value.replace(/[\\"]/g, '\\$&').replace(/\r\n|\r|\n/g, ' ')}"`
}

/**
 * Build note drafts from the flattened pages. Target paths keep the Notion
 * folder structure (subpage folders become store folders) under the optional
 * --folder prefix; collisions after id-stripping get ` (N)` suffixes, keyed
 * case-insensitively so the plan cannot collide on a case-insensitive store
 * volume either.
 */
function buildDrafts(
  pages: ZipEntry[],
  pageSkips: Array<{ entry: ZipEntry; reason: string }>,
  folder: string | undefined,
): { drafts: NoteDraft[]; skipped: SkippedItem[] } {
  const used = new Set<string>()
  const drafts: NoteDraft[] = []
  const skipped: SkippedItem[] = pageSkips.map(({ entry, reason }) => ({
    sourceItem: entry.name,
    reason,
  }))
  for (const page of pages) {
    const result = cleanPageName(page.name)
    if (!result.ok) {
      skipped.push({ sourceItem: page.name, reason: result.reason })
      continue
    }
    let body: string
    try {
      body = utf8.decode(page.data)
    } catch {
      // Plan-phase failure per the spec's failure table: undecodable bytes
      // exit non-zero naming the item, before any write.
      throw new ImportCliError(`page '${page.name}' is not valid UTF-8`, 1)
    }
    const { dirs, title } = result.cleaned
    drafts.push({
      sourceItem: page.name,
      targetPath: uniqueTarget(used, folder, dirs, title),
      content: noteMarkdown(title, body),
    })
  }
  return { drafts, skipped }
}

function folderSegments(folder: string | undefined): string[] {
  if (folder === undefined) return []
  return folder
    .split(/[\\/]/)
    .filter((segment) => segment.length > 0)
}

function uniqueTarget(
  used: Set<string>,
  folder: string | undefined,
  dirs: string[],
  title: string,
): string {
  const prefix = [...folderSegments(folder), ...dirs]
  for (let n = 0; ; n++) {
    const fileName = `${title}${n === 0 ? '' : ` (${n})`}.md`
    const candidate = [...prefix, fileName].join('/')
    const key = candidate.toLowerCase()
    if (!used.has(key)) {
      used.add(key)
      return candidate
    }
  }
}

async function readSourceArchive(sourcePath: string): Promise<Uint8Array> {
  try {
    return await readFile(sourcePath)
  } catch (cause) {
    throw new ImportCliError(`cannot read Notion export at ${sourcePath}: ${describeError(cause)}`, 1, {
      hint: 'export from Notion → Settings → Export → "Markdown & CSV", then pass the .zip file here',
    })
  }
}

/**
 * Native Notion importer (spec art_nax4Okr5 §Per-source behavior, "Notion
 * export"): every .md page becomes a note, subpage folders become store
 * folders, Notion's id suffixes are stripped, CSVs are skipped and reported,
 * and double-wrapped / Part-N.zip exports are unpacked.
 */
export const notionImporter: Importer = {
  source: 'notion',
  async plan(_input: SourceRef, opts: ImportOptions): Promise<ImportPlan> {
    const buffer = await readSourceArchive(opts.sourcePath)
    const content = flattenExport(buffer, `Notion export ${opts.sourcePath}`)
    const { drafts, skipped } = buildDrafts(content.pages, content.skipped, opts.folder)
    const notes = await classifyTargets(opts.storePath, drafts, opts.overwrite)
    return { source: 'notion', notes, skipped }
  },
  async run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink): Promise<ImportRunResult> {
    return executeNativePlan(plan, opts, on)
  },
}
