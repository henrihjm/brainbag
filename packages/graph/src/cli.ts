#!/usr/bin/env node
// brainbag CLI stub — claims the binary and establishes the `graph` command
// group. The subcommands below land in later PRs of the knowledge-graph
// engine epic (build/eval/export need the store + extractors, serve-mcp the
// MCP tool surface); the stub exists so the bin, its tests, and CI gates have
// something real to exercise.

import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export interface CommandResult {
  code: number
  stream: 'stdout' | 'stderr'
  output: string
}

export const USAGE = `brainbag graph — query the knowledge graph extracted from the basic-memory store

Usage:
  brainbag graph <command>

Commands:
  build        Full deterministic rebuild of the graph index from the Markdown store   (lands in a later PR)
  related-to   Walk the neighborhood around an entity                                  (lands in a later PR)
  eval         Measure extraction precision/recall against gold labels                 (lands in a later PR)
  export       Emit the graph as {nodes, edges} JSON for the dashboard                 (lands in a later PR)
  serve-mcp    Serve the graph traversal tools over stdio MCP                          (lands in a later PR)

Options:
  -h, --help   Show this help
`

export function run(argv: readonly string[]): CommandResult {
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
    return { code: 0, stream: 'stdout', output: USAGE }
  }
  return {
    code: 1,
    stream: 'stderr',
    output: `Unknown command: ${argv.join(' ')}\n\n${USAGE}`,
  }
}

export function main(argv: readonly string[]): number {
  const result = run(argv)
  process[result.stream].write(result.output)
  return result.code
}

// Entry point when executed as the `brainbag` bin (dist/cli.js); realpath
// resolves pnpm's symlinked .bin shims.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2))
}
