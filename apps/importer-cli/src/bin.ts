import { runCli, realDeps } from './cli.js'

const code = await runCli(process.argv.slice(2), realDeps())
process.exit(code)
