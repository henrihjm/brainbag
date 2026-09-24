// Public surface of the brainbag graph engine. The GraphStore API,
// extractors, and eval harness arrive with their own subtasks; the CLI stub
// is the first consumer-facing seam.
export { USAGE, main, run } from './cli.js'
export type { CommandResult } from './cli.js'
