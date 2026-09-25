#!/usr/bin/env node
// brainbag CLI — claims the binary and establishes the `graph` command
// group. build/related-to/export land in later PRs of the
// knowledge-graph-engine epic; eval runs the precision harness against gold
// labels (see eval.ts); serve-mcp serves the two graph_* traversal tools
// over stdio MCP (see mcp.ts).

import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { resolveGraphDbPath, startGraphMcpServer } from './mcp.js'
import {
  DEFAULT_GUARDS,
  EvalGoldError,
  PRECISION_FLOOR,
  formatReport,
  formatReportJson,
  gateCheck,
  runEval,
} from './eval.js'

export interface CommandResult {
  code: number
  stream: 'stdout' | 'stderr'
  output: string
  /** Set only by serve-mcp: main() starts the blocking stdio server from it. */
  serveOptions?: ServeMcpOptions
  /** Set only by eval: main() runs the async eval harness from it. */
  evalOptions?: EvalOptions
}

export interface ServeMcpOptions {
  /** --db override; undefined = BRAINBAG_GRAPH_DB, then the spec default. */
  db?: string
}

export interface EvalOptions {
  /** --corpus: Markdown store directory to extract. */
  corpus: string
  /** --gold override; default <corpus>/../gold.json (the fixtures layout). */
  gold?: string
  /** --format: table (default) | json */
  format: 'table' | 'json'
  /** --precision-floor: overall precision gate (default 0.9). */
  precisionFloor: number
}

export const USAGE = `brainbag graph — query the knowledge graph extracted from the basic-memory store

Usage:
  brainbag graph <command>

Commands:
  build        Full deterministic rebuild of the graph index from the Markdown store   (lands in a later PR)
  related-to   Walk the neighborhood around an entity                                  (lands in a later PR)
  eval         Measure extraction precision/recall against gold labels
  export       Emit the graph as {nodes, edges} JSON for the dashboard                 (lands in a later PR)
  serve-mcp    Serve the graph_* traversal tools over stdio MCP

eval options:
  --corpus <dir>            Markdown store directory to extract (required)
  --gold <file>             Gold labels (default: <corpus>/../gold.json)
  --format table|json       Report format (default: table)
  --precision-floor <num>   Fail below this overall precision (default: 0.9)

serve-mcp options:
  --db <file>   SQLite index to serve (default: BRAINBAG_GRAPH_DB, then
                ~/basic-memory/.graph/index.sqlite). A missing index serves
                empty results — build it first with 'brainbag graph build'.

Options:
  -h, --help   Show this help
`

export function run(argv: readonly string[]): CommandResult {
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    return { code: 0, stream: 'stdout', output: USAGE }
  }
  if (argv[0] === 'serve-mcp') return serveMcpResult(argv.slice(1))
  if (argv[0] === 'eval') return evalCommandResult(argv.slice(1))
  return {
    code: 1,
    stream: 'stderr',
    output: `Unknown command: ${argv.join(' ')}\n\n${USAGE}`,
  }
}

/**
 * Pure eval argument handling: parse flags and return the run intent in
 * evalOptions — main() performs the effectful, async harness run.
 */
export function evalCommandResult(args: readonly string[]): CommandResult {
  let corpus: string | undefined
  let gold: string | undefined
  let format: EvalOptions['format'] = 'table'
  let precisionFloor = PRECISION_FLOOR

  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    const value = args[i + 1] as string | undefined
    const consumeValue = (): string => {
      i++
      return value as string
    }
    if (arg === '--corpus') {
      if (value === undefined || value.startsWith('--')) {
        return evalUsageError('--corpus requires a directory')
      }
      corpus = consumeValue()
      continue
    }
    if (arg === '--gold') {
      if (value === undefined || value.startsWith('--')) {
        return evalUsageError('--gold requires a file path')
      }
      gold = consumeValue()
      continue
    }
    if (arg === '--format') {
      if (value !== 'table' && value !== 'json') {
        return evalUsageError(`--format must be "table" or "json", got: ${value ?? ''}`)
      }
      format = consumeValue() as EvalOptions['format']
      continue
    }
    if (arg === '--precision-floor') {
      if (value === undefined) return evalUsageError('--precision-floor requires a number')
      const parsed = Number(value)
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 1) {
        return evalUsageError(`--precision-floor must be a number between 0 and 1, got: ${value}`)
      }
      precisionFloor = parsed
      consumeValue()
      continue
    }
    if (arg.startsWith('--corpus=')) corpus = arg.slice('--corpus='.length)
    else if (arg.startsWith('--gold=')) gold = arg.slice('--gold='.length)
    else if (arg.startsWith('--format=')) {
      const value = arg.slice('--format='.length)
      if (value !== 'table' && value !== 'json') {
        return evalUsageError(`--format must be "table" or "json", got: ${value}`)
      }
      format = value as EvalOptions['format']
    } else if (arg.startsWith('--precision-floor=')) {
      const value = arg.slice('--precision-floor='.length)
      const parsed = Number(value)
      if (Number.isNaN(parsed) || parsed < 0 || parsed > 1) {
        return evalUsageError(`--precision-floor must be a number between 0 and 1, got: ${value}`)
      }
      precisionFloor = parsed
    } else {
      return evalUsageError(`Unknown eval argument: ${arg}`)
    }
  }
  if (corpus === undefined) return evalUsageError('--corpus <dir> is required')
  return {
    code: 0,
    stream: 'stdout',
    output: '',
    evalOptions: { corpus, gold, format, precisionFloor },
  }
}

function evalUsageError(message: string): CommandResult {
  return {
    code: 1,
    stream: 'stderr',
    output: `eval: ${message}\n\n${USAGE}`,
  }
}

/** Effectful eval run: build over the corpus, compare, gate, and report. */
export async function evalCommand(options: EvalOptions): Promise<CommandResult> {
  try {
    const outcome = await runEval({ corpus: options.corpus, gold: options.gold })
    const gate = gateCheck(outcome, DEFAULT_GUARDS, options.precisionFloor)
    const output =
      options.format === 'json'
        ? formatReportJson(outcome, gate, options.precisionFloor)
        : formatReport(outcome, gate, options.precisionFloor)
    return { code: gate.passes ? 0 : 1, stream: 'stdout', output }
  } catch (cause) {
    if (cause instanceof EvalGoldError) {
      return { code: 1, stream: 'stderr', output: `${cause.message}\n` }
    }
    return {
      code: 1,
      stream: 'stderr',
      output: `brainbag graph eval: ${errorMessage(cause)}\n`,
    }
  }
}

/**
 * Pure serve-mcp argument handling: parse --db and return the start intent
 * in serveOptions — main() performs the effectful, blocking server start.
 */
function serveMcpResult(args: readonly string[]): CommandResult {
  let db: string | undefined
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string
    if (arg === '--db') {
      const value = args[i + 1] as string | undefined
      if (value === undefined || value.startsWith('--')) {
        return {
          code: 1,
          stream: 'stderr',
          output: `serve-mcp: --db requires a path\n\n${USAGE}`,
        }
      }
      db = value
      i++
      continue
    }
    if (arg.startsWith('--db=')) {
      db = arg.slice('--db='.length)
      continue
    }
    return {
      code: 1,
      stream: 'stderr',
      output: `Unknown serve-mcp argument: ${arg}\n\n${USAGE}`,
    }
  }
  return { code: 0, stream: 'stdout', output: '', serveOptions: { db } }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

/** Run the stdio MCP server until the client disconnects. */
async function serveMcp(options: ServeMcpOptions): Promise<void> {
  const handle = await startGraphMcpServer({
    dbPath: resolveGraphDbPath({ dbFlag: options.db, env: process.env }),
  })
  await handle.waitClosed()
  await handle.close()
}

export function main(argv: readonly string[]): number {
  // The bin is `brainbag graph <command>`; strip the group token.
  const args = argv[0] === 'graph' ? argv.slice(1) : argv
  const result = run(args)
  if (result.serveOptions !== undefined) {
    // The stdio server blocks for the life of the connection — a process
    // effect, not a command → output mapping, so main() starts it here.
    void serveMcp(result.serveOptions).catch((cause: unknown) => {
      process.stderr.write(`brainbag graph serve-mcp: ${errorMessage(cause)}\n`)
      process.exitCode = 1
    })
    return 0
  }
  if (result.evalOptions !== undefined) {
    // The eval harness resolves in microtasks only (synchronous fs + sqlite) —
    // the loop stays alive until the exit code lands.
    void evalCommand(result.evalOptions).then((evalResult) => {
      process[evalResult.stream].write(evalResult.output)
      process.exitCode = evalResult.code
    })
    return 0
  }
  process[result.stream].write(result.output)
  return result.code
}

// Entry point when executed as the `brainbag` bin (dist/cli.js); realpath
// resolves pnpm's symlinked .bin shims.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
