import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { classifyTargets, executeNativePlan, type NoteDraft } from '../executor.js'
import { ImportCliError, describeError } from '../errors.js'
import { isDirectory } from '../fsio.js'
import type {
  Importer,
  ImportOptions,
  ImportPlan,
  ImportRunResult,
  ProgressSink,
  SkippedItem,
  SourceRef,
} from '../types.js'

/**
 * Obsidian vault importer (spec art_nax4Okr5 §Per-source behavior, "Obsidian
 * vault"): every `.md` file becomes a note, nested folders map to store
 * folders, and note content passes through verbatim — Obsidian wikilinks are
 * the same `[[syntax]]` basic-memory resolves, and preserving frontmatter
 * byte-for-byte means an undo restores exactly what was there before.
 *
 * Skipped, reported once per item: dot-prefixed directories (`.obsidian/` and
 * `.trash/` per the spec; Obsidian itself hides every dot-folder, and `.git/`
 * must never become notes), dot-files, and non-Markdown assets.
 */

interface VaultScan {
  drafts: NoteDraft[]
  skipped: SkippedItem[]
}

/** Dot-prefixed dirs are vault plumbing, not content — Obsidian hides them too. */
function hiddenDirReason(name: string): string {
  if (name === '.obsidian') return 'Obsidian config directory — skipped entirely'
  if (name === '.trash') return 'Obsidian trash — skipped entirely'
  return 'hidden directory — skipped entirely'
}

function isMarkdown(name: string): boolean {
  return name.toLowerCase().endsWith('.md')
}

/**
 * Walk the vault depth-first in codepoint-sorted order so plans and progress
 * are deterministic across platforms. Only real directories are recursed
 * into — symlinks are reported skipped, which also rules out cycles.
 */
async function walkVault(absDir: string, relPrefix: string, scan: VaultScan): Promise<void> {
  const entries = await readdir(absDir, { withFileTypes: true })
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  for (const entry of entries) {
    const rel = relPrefix === '' ? entry.name : `${relPrefix}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.')) {
        scan.skipped.push({ sourceItem: `${rel}/`, reason: hiddenDirReason(entry.name) })
        continue
      }
      await walkVault(path.join(absDir, entry.name), rel, scan)
      continue
    }
    if (!entry.isFile()) {
      scan.skipped.push({ sourceItem: rel, reason: 'not a regular file (symlink or special) — skipped' })
      continue
    }
    if (entry.name.startsWith('.')) {
      scan.skipped.push({ sourceItem: rel, reason: 'hidden file — skipped' })
      continue
    }
    if (!isMarkdown(entry.name)) {
      scan.skipped.push({ sourceItem: rel, reason: 'non-Markdown asset — not imported' })
      continue
    }
    const content = await readNote(path.join(absDir, entry.name), rel)
    scan.drafts.push({ sourceItem: rel, targetPath: rel, content })
  }
}

/**
 * Read one vault note as strict UTF-8 (the format Obsidian writes). The
 * default decoder strips a leading BOM; anything undecodable fails the plan
 * phase with the offending file named — before any write (spec §failure table).
 */
async function readNote(abs: string, rel: string): Promise<string> {
  let bytes: Buffer
  try {
    bytes = await readFile(abs)
  } catch (cause) {
    throw new ImportCliError(`cannot read vault note '${rel}': ${describeError(cause)}`)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ImportCliError(
      `cannot import '${rel}': not valid UTF-8 — re-save the note as UTF-8 in Obsidian and retry`,
      1,
    )
  }
}

/** `--folder <name>` nests the whole vault under that store subfolder. */
function underFolder(drafts: NoteDraft[], folder: string | undefined): NoteDraft[] {
  if (folder === undefined) return drafts
  return drafts.map((draft) => ({ ...draft, targetPath: `${folder}/${draft.targetPath}` }))
}

export const obsidianImporter: Importer = {
  source: 'obsidian',

  /** Parse the vault fully and classify every target; no writes. */
  async plan(input: SourceRef, opts: ImportOptions): Promise<ImportPlan> {
    const vaultPath = path.resolve(input.path)
    if (!(await isDirectory(vaultPath))) {
      throw new ImportCliError(`Obsidian vault not found at ${vaultPath}`, 1, {
        hint: 'pass the vault root — the folder containing .obsidian/ and your .md notes',
      })
    }
    const scan: VaultScan = { drafts: [], skipped: [] }
    await walkVault(vaultPath, '', scan)
    const notes = await classifyTargets(opts.storePath, underFolder(scan.drafts, opts.folder), opts.overwrite)
    return { source: 'obsidian', notes, skipped: scan.skipped }
  },

  /** Native execute path: direct writes with per-note progress. */
  async run(plan: ImportPlan, opts: ImportOptions, on: ProgressSink): Promise<ImportRunResult> {
    return executeNativePlan(plan, opts, on)
  },
}
