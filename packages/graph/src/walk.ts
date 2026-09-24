import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export interface StoreFile {
  /** Absolute path of the Markdown file. */
  absPath: string
  /** Store-root-relative path with POSIX separators. */
  relPath: string
}

// Deterministic, read-only walk of the note store: regular `.md` files only,
// sorted by store-relative path. Hidden entries (`.graph`, `.git`,
// `.obsidian`, …) and symlinks are skipped, so the walk never indexes the
// engine's own index and cannot escape the store through a link.
export function walkMarkdownFiles(storeDir: string): StoreFile[] {
  const files: StoreFile[] = []
  const visit = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
      const abs = join(dir, entry.name)
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) visit(abs, rel)
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        files.push({ absPath: abs, relPath: rel })
      }
    }
  }
  visit(storeDir, '')
  return files.sort((a, b) =>
    a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0,
  )
}
