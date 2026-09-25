import { appleNotesImporter } from './apple-notes/importer.js'
import { runCli, realDeps } from './cli.js'

const code = await runCli(
  process.argv.slice(2),
  realDeps({
    'apple-notes': appleNotesImporter,
  }),
)
process.exit(code)
