// Doctor v2 contracts — the seam every later wave builds against (spec: "Core contracts").
//
// Check modules import from this file only. The `Environment` port is their
// entire view of the user's machine: no check module ever imports `fs`, `net`,
// or `child_process` directly. The Node adapter lives in environment/node.ts;
// tests bind the port to synthetic fixtures (spec D4).

/** Finding severity, ordered error > warn > info. */
export type Severity = "error" | "warn" | "info";

/**
 * Whether `--fix` may apply a finding's repair ("auto"), the human must
 * ("manual"), or no repair exists ("none"). Findings with no repair say so
 * explicitly (spec: command surface).
 */
export type FixKind = "auto" | "manual" | "none";

/** Audit categories — also the audit-matrix fixture's id prefix (mcp. / store. / env. / sys.). */
export type CheckCategory = "mcp" | "store" | "env" | "sys";

/** Supported platforms (spec D7 — Windows is out of scope). */
export type Platform = "darwin" | "linux";

/** JSON-safe scalar values a finding's evidence may carry. */
export type EvidenceValue = string | number | boolean | null;

/**
 * How `--fix` touches a file. "merge" inserts into a parsed client config
 * (never a whole-file replacement); "prepend" adds text ahead of existing
 * bytes (front matter); "create" writes a new file (stub note). The fix
 * runner never deletes, renames, or restructures (spec D2).
 */
export type FileEditKind = "merge" | "prepend" | "create";

export interface FileEditPlan {
  path: string;
  kind: FileEditKind;
  /** For "merge": the parsed entry to merge into the client config's structure. */
  entry?: unknown;
  /** For "prepend"/"create": the exact text to write ahead of existing bytes, or as the new file's content. */
  content?: string;
}

export interface FixPlan {
  kind: FixKind;
  /** Shown in the report and printed before `--fix` applies it. */
  description: string;
  /** env fixes: exact argv, e.g. ["uv", "tool", "install", "basic-memory", "--prerelease=allow"]. */
  command?: string[];
  /** config/store fixes: merge-or-prepend plan, never replace. */
  fileEdit?: FileEditPlan;
  /** e.g. "restart Claude Desktop to pick up the new config". */
  restartHint?: string;
}

export interface Finding {
  /** Matches the audit matrix, e.g. "mcp.cursor.command-canonical". */
  checkId: string;
  severity: Severity;
  title: string;
  /** Why this matters, in one plain sentence. */
  explanation: string;
  /** Concrete evidence: paths, offending values, line numbers. */
  evidence: Record<string, EvidenceValue>;
  fix: FixPlan;
}

export interface CheckResult {
  findings: Finding[];
  /** Why this check produced nothing: client not installed, offline, CLI absent, ... */
  skipped?: { reason: string };
}

/** Resolved CLI flags handed to every check. */
export interface DoctorOptions {
  fix: boolean;
  json: boolean;
  /** undefined = all categories. */
  categories?: CheckCategory[];
  /** undefined = all registered checks. */
  checks?: string[];
  /** --home override for all store/config paths. */
  home?: string;
  /** Spawn/handshake timeout in ms (default 10000). */
  timeoutMs: number;
  noNetwork: boolean;
}

export interface CheckContext {
  env: Environment;
  options: DoctorOptions;
}

export interface Check {
  id: string;
  category: CheckCategory;
  run(ctx: CheckContext): Promise<CheckResult>;
}

// ---------------------------------------------------------------------------
// Environment port — the single seam to the machine.
// ---------------------------------------------------------------------------

export interface SpawnOpts {
  /** Kill the child after this many ms. Undefined = wait indefinitely. */
  timeoutMs?: number;
  /**
   * Text to write to the child's stdin, closing the pipe after writing —
   * how the MCP handshake speaks JSON-RPC to a stdio server. Write errors
   * (e.g. EPIPE when the child dies first) never reject the spawn.
   */
  stdin?: string;
}

export interface SpawnResult {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  /** True when the timeout kill path fired. */
  timedOut: boolean;
  /** Set instead of rejecting when the command could not be spawned (e.g. ENOENT). */
  spawnError: string | null;
}

export interface StatInfo {
  exists: boolean;
  readable: boolean;
  /** Bytes; 0 when the path does not exist. */
  size: number;
  mtimeMs: number;
}

export type HttpProbeResult = "ok" | "unreachable" | "offline";

export interface Environment {
  platform: Platform;
  /** --home override lands here; every path derives from it. */
  home: string;
  /** PATH lookup, including ~/.local/bin even when it is not on PATH. Resolved absolute path or null. */
  which(name: string): Promise<string | null>;
  /** Spawn a command; kill after opts.timeoutMs — the doctor never hangs on a wedged server. */
  spawn(cmd: string[], opts?: SpawnOpts): Promise<SpawnResult>;
  /** File content; null = unreadable/absent, never throws. */
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, content: string): Promise<void>;
  /**
   * Recursive listing of regular files under dir whose basename matches the
   * glob pattern (e.g. "*.md" — `*` spans any characters except "/").
   * [] when dir is absent or unreadable.
   */
  listFiles(dir: string, pattern: string): Promise<string[]>;
  stat(path: string): Promise<StatInfo>;
  /** Bytes available on the volume holding path; null = unknown. */
  diskFree(path: string): Promise<number | null>;
  /**
   * HEAD the URL within budgetMs. "ok" = any HTTP response; "unreachable" =
   * request failed or budget exceeded; "offline" = the name never resolved
   * (no usable network path).
   */
  probeHttp(url: string, budgetMs: number): Promise<HttpProbeResult>;
  /** Latest version of a package on PyPI; null = offline/unavailable. */
  pypiLatest(name: string): Promise<string | null>;
  /**
   * Whether the shell's CONFIGURED PATH contains dir (exact segment match,
   * trailing slashes ignored) — the PATH as the user's shell sees it, NOT
   * counting which()'s ~/.local/bin fallback. env.path's include/miss
   * distinction reads this.
   */
  pathIncludesDir(dir: string): Promise<boolean>;
}
