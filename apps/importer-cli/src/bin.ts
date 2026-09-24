import { runCli, realDeps } from './cli.js'
import { builtInImporters } from './importers/registry.js'

const code = await runCli(process.argv.slice(2), realDeps(builtInImporters))
process.exit(code)
