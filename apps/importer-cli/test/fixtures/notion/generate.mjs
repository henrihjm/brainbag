// Regenerates the committed fixture zips from the loose `export/` tree:
//   node test/fixtures/notion/generate.mjs
//
// - notion-export.zip — the export as Notion ships it: every file and folder
//   carries Notion's " <32-hex-id>" suffix, one `_all.csv` database export,
//   and nested subpage folders.
// - double-wrapped.zip — the same export nested inside a UUID-named wrapper
//   zip (the double-wrapped quirk: research art_hoySWTXq §Q3.2).
//
// Run from apps/importer-cli/. The zips are committed so tests need no
// generation step; regenerate after editing the loose tree.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

const here = path.dirname(fileURLToPath(import.meta.url))
const exportDir = path.join(here, 'export')

async function collect(dir, prefix = '') {
  const files = {}
  const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      Object.assign(files, await collect(path.join(dir, entry.name), rel))
    } else {
      files[rel] = new Uint8Array(await readFile(path.join(dir, entry.name)))
    }
  }
  return files
}

const files = await collect(exportDir)
const inner = zipSync(files)
await writeFile(path.join(here, 'notion-export.zip'), inner)
await writeFile(
  path.join(here, 'double-wrapped.zip'),
  zipSync({ 'Export-2f0a9c8e-7b6d-4a3f-8e7d-6c5b4a3f2e1d.zip': inner }),
)
console.log(`wrote notion-export.zip (${Object.keys(files).length} entries) and double-wrapped.zip`)
