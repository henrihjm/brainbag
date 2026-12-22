/**
 * `brainbag-import import md` — plain Markdown zip source (spec art_nax4Okr5,
 * §Per-source behavior "Plain Markdown zip"; format facts art_hoySWTXq §Q3.7).
 *
 * `*.md` entries at any depth become notes; nested directories become store
 * folders; original paths are preserved so structure survives the import.
 * Frontmatter is optional: files without it get one injected (title from the
 * first H1, else the filename); files with frontmatter pass through
 * byte-for-byte. Dotdirs, `__MACOSX/`, and non-Markdown assets are skipped and
 * reported. Caps (uncompressed size, entry count) are enforced before any
 * extraction; non-UTF-8 Markdown is a clear plan-phase error, so a bad source
 * never touches the store.
 */
import { ImportCliError } from '../errors.js'
import { classifyTargets, executeNativePlan, type NoteDraft } from '../executor.js'
import { buildFrontmatter, hasFrontmatter, sanitizeSegment, titleFromH1 } from '../frontmatter.js'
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

const DEFAULT_MAX_UNCOMPRESSED_BYTES = 1024 ** 3 // 1 GiB
const DEFAULT_MAX_ENTRIES = 100_000
const fatalUtf8 = new TextDecoder('utf-8', { fatal: true })

export interface MdImporterOptions {
  /** Total uncompressed size of the Markdown entries, checked before any read. */
  maxUncompressedBytes?: number
  /** Maximum central-directory entries in the archive (zip-bomb guard). */
  maxEntries?: number
}

export function createMdImporter(options: MdImporterOptions = {}): Importer {
  const maxUncompressedBytes = options.maxUncompressedBytes ?? DEFAULT_MAX_UNCOMPRESSED_BYTES
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES
  return {
    source: 'md',
    async plan(_input: SourceRef, opts: ImportOptions): Promise<ImportPlan> {
      await assertZipSource(opts.sourcePath)
      const zip = await openZip(opts.sourcePath, { maxEntries })
      try {
        const mdEntries: ZipEntry[] = []
        const skipped: SkippedItem[] = []
        for (const entry of zip.entries) {
          if (entry.isDir) continue
          // Zip names are untrusted input: refuse traversal before skip rules,
          // so a `..` entry can never hide behind the dot-prefix skip.
          assertSafeEntryName(entry.name)
          const reason = mdSkipReason(entry.name)
          if (reason !== null) {
            skipped.push({ sourceItem: entry.name, reason })
            continue
          }
          mdEntries.push(entry)
        }

        // Cap check over central-directory metadata — before anything is extracted.
        const totalBytes = mdEntries.reduce((sum, e) => sum + e.uncompressedSize, 0)
        if (totalBytes > maxUncompressedBytes) {
          throw new ImportCliError(
            `archive holds ${mib(totalBytes)} of Markdown across ${mdEntries.length} entries, over the ${mib(maxUncompressedBytes)} cap — nothing was extracted`,
            1,
            { hint: 're-zip only the notes you need, or import the folder in parts' },
          )
        }

        const drafts: NoteDraft[] = []
        const taken = new Map<string, string>()
        for (const entry of mdEntries) {
          const bytes = await zip.read(entry)
          let content: string
          try {
            content = fatalUtf8.decode(bytes)
          } catch {
            throw new ImportCliError(
              `entry '${entry.name}' is not valid UTF-8 — re-encode it as UTF-8 and retry (nothing was written)`,
              1,
            )
          }
          const target = targetPathFor(entry.name, opts.folder, taken)
          if (target === null) {
            skipped.push({
              sourceItem: entry.name,
              reason: `another file maps to the same target '${targetOf(entry.name, opts.folder)}'`,
            })
            continue
          }
          drafts.push({
            sourceItem: entry.name,
            targetPath: target,
            content: withTitleFrontmatter(content, entry.name),
          })
        }

        const notes = await classifyTargets(opts.storePath, drafts, opts.overwrite)
        return { source: 'md', notes, skipped }
      } finally {
        await zip.close()
      }
    },
    async run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink): Promise<ImportRunResult> {
      return executeNativePlan(plan, opts, on)
    },
  }
}

/**
 * Store-relative target for an entry, or null when another entry already
 * claimed it (collision after sanitization). Zip directories map to store
 * folders, `--folder` prefixes everything, and path-traversal segments are
 * refused outright — zip names are untrusted input.
 */
function targetPathFor(
  entryName: string,
  folder: string | undefined,
  taken: Map<string, string>,
): string | null {
  const target = targetOf(entryName, folder)
  if (taken.has(target)) return null
  taken.set(target, entryName)
  return target
}

function targetOf(entryName: string, folder: string | undefined): string {
  assertSafeEntryName(entryName)
  const rel = entryName.split('/').map(sanitizeSegment).join('/')
  return folder !== undefined ? `${folder}/${rel}` : rel
}

/** `.`/`..` segments escape the store folder — a hard error, never a skip. */
function assertSafeEntryName(entryName: string): void {
  if (entryName.split('/').some((s) => s === '.' || s === '..')) {
    throw new ImportCliError(`entry '${entryName}' contains a path-traversal segment — refusing it`, 1)
  }
}

/**
 * Why a zip entry is skipped by the md importer, or null when it is a note:
 * dot-prefixed path segments (`.obsidian/`, `.git/`, `.DS_Store`, resource
 * forks), `__MACOSX/` metadata, and anything that is not `*.md`
 * (case-insensitive) — assets are reported, not imported.
 */
function mdSkipReason(name: string): string | null {
  const segments = name.split('/')
  if (segments.some((s) => s === '__MACOSX')) return 'macOS metadata (__MACOSX)'
  if (segments.some((s) => s.startsWith('.'))) return 'hidden file (dot-prefixed path)'
  if (!/\.md$/i.test(name)) return 'not a Markdown file (asset)'
  return null
}

/** Frontmatter is optional: inject title + type when the file has none; pass through otherwise. */
function withTitleFrontmatter(content: string, entryName: string): string {
  if (hasFrontmatter(content)) return content
  const fallback = entryName.split('/').pop() ?? entryName
  const withoutExt = fallback.replace(/\.md$/i, '')
  const title = titleFromH1(content) ?? withoutExt
  return (
    buildFrontmatter([
      ['title', title],
      ['type', 'note'],
    ]) + content
  )
}

function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toLocaleString('en-US', { maximumFractionDigits: 1 })} MiB`
}

/** The registered md importer, with default caps. */
export const mdImporter: Importer = createMdImporter()
