#!/usr/bin/env node
// brainbag CLI — claims the binary and establishes the `graph` command
// group. build/related-to/eval/export land in later PRs of the
// knowledge-graph-engine epic; serve-mcp serves the two graph_* traversal
// tools over stdio MCP (see mcp.ts).

import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { resolveGraphDbPath, startGraphMcpServer } from './mcp.js'

export interface CommandResult {
  code: number
  stream: 'stdout' | 'stderr'
  output: string
  /** Set only by serve-mcp: main() starts the blocking stdio server from it. */
  serveOptions?: ServeMcpOptions
}

export interface ServeMcpOptions {
  /** --db override; undefined = BRAINBAG_GRAPH_DB, then the spec default. */
  db?: string
}

export const USAGE = `brainbag graph — query the knowledge graph extracted from the basic-memory store

Usage:
  brainbag graph <command>

Commands:
  build        Full deterministic rebuild of the graph index from the Markdown store   (lands in a later PR)
  related-to   Walk the neighborhood around an entity                                  (lands in a later PR)
  eval         Measure extraction precision/recall against gold labels                 (lands in a later PR)
  export       Emit the graph as {nodes, edges} JSON for the dashboard                 (lands in a later PR)
  serve-mcp    Serve the graph_* traversal tools over stdio MCP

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
  return {
    code: 1,
    stream: 'stderr',
    output: `Unknown command: ${argv.join(' ')}\n\n${USAGE}`,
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
  process[result.stream].write(result.output)
  return result.code
}

// Entry point when executed as the `brainbag` bin (dist/cli.js); realpath
// resolves pnpm's symlinked .bin shims.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
