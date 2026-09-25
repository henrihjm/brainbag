// Public surface of the brainbag graph engine: the data model + GraphStore
// are the contract every surface (CLI, MCP, dashboard) builds on; the CLI
// subcommands land in later PRs of the epic.
export { USAGE, main, run, evalCommand, evalCommandResult } from './cli.js'
export type { CommandResult, EvalOptions, ServeMcpOptions } from './cli.js'
export { ENTITY_TYPES, MENTION_SIGNALS } from './model.js'
export type {
  BuildOptions,
  BuildReport,
  EntityType,
  GraphEntity,
  GraphMention,
  GraphRelation,
  GraphStore,
  MentionSignal,
  Neighborhood,
  RelatedEntry,
  RelatedOptions,
  StoreInfo,
} from './model.js'
export { SqliteGraphStore } from './store.js'
export type { EntityDetail, EntityInput, SqliteGraphStoreOptions } from './store.js'
export {
  DEFAULT_GUARDS,
  EvalGoldError,
  MAX_REPORTED_DIFFS,
  PRECISION_FLOOR,
  compareCorpusToGold,
  evaluateGraph,
  formatReport,
  formatReportJson,
  gateCheck,
  loadGold,
  runEval,
} from './eval.js'
export type {
  BuiltGraph,
  EvalDiff,
  EvalGuards,
  EvalMetrics,
  EvalOutcome,
  EvalParity,
  EvalRunOptions,
  GateResult,
  Gold,
  GoldNote,
  PrecisionRecall,
} from './eval.js'
export {
  createGraphMcpServer,
  DEFAULT_GRAPH_DB,
  GRAPH_DB_ENV,
  graphGet,
  graphRelated,
  resolveGraphDbPath,
  startGraphMcpServer,
} from './mcp.js'
export type { GraphMcpServerHandle, GraphToolStore } from './mcp.js'
