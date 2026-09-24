// Client detection + config state resolution for the mcp check family.
//
// Detection semantics (spec D7): a client counts as installed when its
// config directory exists — the directory is what the user (or install.sh)
// created; the file inside may legitimately be absent yet. Claude Desktop is
// additionally macOS-only: no documented Linux config path exists, so on
// Linux it reports platform-unsupported with that reason (its rows stay
// visible in every report as skipped-with-reason, never failing).
//
// Detection, read, and parse all flow through the Environment port — this
// module never imports fs (spec: "Ports and pure checks").

import {
  CLIENT_DISPLAY_NAMES,
  canonicalEntry,
  configFormat,
  configPath,
  SERVER_NAME,
  serversKey,
  type ClientName,
} from "../clients.ts";
// The one third-party parser the doctor carries: codex's config is TOML, and
// a hand-rolled reader would false-positive on real configs — a wrong
// "unparseable" error is worse than a small, dependency-free library.
import { parse as parseToml } from "smol-toml";
import type { Environment, EvidenceValue } from "../types.ts";

/**
 * How detection resolved. `platform-unsupported` is D7's skip-with-reason
 * (Claude Desktop on Linux — no documented config path): every row skips,
 * including installed. `not-installed` is a real absence: the installed row
 * reports info, and every other row skips — never a failure.
 */
export type InstalledState =
  | { status: "installed"; detectedVia: string }
  | { status: "not-installed"; reason: string }
  | { status: "platform-unsupported"; reason: string };

/**
 * Detect one client. Uniform rule: the client's config directory (parent of
 * the documented config path) exists. Claude Code is the exception — its
 * config lives directly in home (`~/.claude.json`), so directory presence is
 * meaningless; the install surface there is the config file or the `claude`
 * CLI. Claude Desktop is macOS-only: no documented Linux config path exists
 * (spec D7), so on Linux it reports platform-unsupported and every
 * claude-desktop row shows up as skipped-with-reason, never failing.
 */
export async function detectClient(client: ClientName, env: Environment): Promise<InstalledState> {
  if (client === "claude-desktop" && env.platform !== "darwin") {
    return {
      status: "platform-unsupported",
      reason: "no documented config path on Linux — Claude Desktop checks are macOS-only (spec D7)",
    };
  }
  const configDir = clientConfigDir(client, env.platform, env.home);
  if (configDir === null) {
    // Unreachable (the platform guard above covers the only null case), but
    // the port forbids guessing paths — a null derivation is a hard skip.
    return { status: "not-installed", reason: "no documented config path on this platform" };
  }
  if (client === "claude-code") {
    const file = configFilePath(client, env.platform, env.home);
    if (file !== null && (await env.stat(file)).exists) {
      return { status: "installed", detectedVia: file };
    }
    const cli = await env.which("claude");
    if (cli !== null) return { status: "installed", detectedVia: `claude CLI at ${cli}` };
    return {
      status: "not-installed",
      reason: `no ${file} and no claude CLI on PATH — see configs/claude-code.md for the wiring`,
    };
  }
  const dirStat = await env.stat(configDir);
  if (dirStat.exists && !dirStat.readable) {
    // A directory we cannot read exists — installed, but its checks cannot
    // run. Surfaced as a detection problem rather than silently skipping.
    return { status: "installed", detectedVia: `directory exists but is not readable: ${configDir}` };
  }
  if (!dirStat.exists) {
    return {
      status: "not-installed",
      reason: `${configDir} not found (client not installed) — see configs/ for its template`,
    };
  }
  return { status: "installed", detectedVia: configDir };
}

/**
 * The config file's absolute path (home-joined) for the given platform, or
 * null where none is documented (Claude Desktop on Linux — spec D7). Simple
 * "/" joins: config paths are home-relative POSIX by definition.
 */
export function configFilePath(client: ClientName, platform: Environment["platform"], home: string): string | null {
  const relative = configPath(client, platform);
  return relative === null ? null : `${home}/${relative}`;
}

/**
 * The config path after detection has guaranteed the client is auditable on
 * this platform. The throw is a wiring bug guard (an unchecked detection
 * status), never a user-facing path.
 */
export function requireConfigPath(client: ClientName, env: Environment): string {
  const path = configFilePath(client, env.platform, env.home);
  if (path === null) {
    throw new Error(
      `${client}: no documented config path on ${env.platform} — detection should have skipped this check`,
    );
  }
  return path;
}

/**
 * The client's config directory — the install surface the installed check
 * detects. Derived from the documented config path's parent so fixture,
 * check, and template can never disagree about where a client lives.
 */
export function clientConfigDir(client: ClientName, platform: Environment["platform"], home: string): string | null {
  const relative = configPath(client, platform);
  if (relative === null) return null;
  const cut = relative.lastIndexOf("/");
  return `${home}/${cut === -1 ? "" : relative.slice(0, cut)}`;
}

export interface ParsedConfig {
  content: string;
  parsed: unknown;
}

/** A client config's readability problem, with the evidence the finding carries. */
export type ConfigProblem =
  | { kind: "missing"; path: string }
  | { kind: "unreadable"; path: string }
  | { kind: "unparseable"; path: string; format: "json" | "toml"; message: string };

/**
 * Read and parse a client config. null = no problem, the parsed document is
 * returned. Absent/unreadable/unparseable are values, not throws — the
 * config-parse check maps each onto its finding.
 */
export async function readClientConfig(
  client: ClientName,
  env: Environment,
  path: string,
): Promise<{ problem: ConfigProblem } | { config: ParsedConfig }> {
  const stat = await env.stat(path);
  if (!stat.exists) return { problem: { kind: "missing", path } };
  const content = await env.readFile(path);
  if (content === null) return { problem: { kind: "unreadable", path } };
  const parsed = parseConfig(configFormat(client), content);
  if (parsed instanceof ParseFailure) return { problem: { kind: "unparseable", path, format: configFormat(client), message: parsed.message } };
  return { config: { content, parsed } };
}

/** A parse failure as a value (the port's readFile contract: errors are evidence, not throws). */
class ParseFailure {
  constructor(readonly message: string) {}
}

function parseConfig(format: "json" | "toml", content: string): unknown | ParseFailure {
  try {
    return format === "toml" ? parseToml(content) : JSON.parse(content) as unknown;
  } catch (err) {
    return new ParseFailure(err instanceof Error ? err.message : String(err));
  }
}

/**
 * The client's server-entry nesting path. JSON clients nest under
 * clients.ts's serversKey ("mcpServers", or VS Code's "mcp" → "servers");
 * Codex's TOML table is `mcp_servers` (snake_case, per configs/codex.md) —
 * clients.ts's serversKey documents JSON nesting only, so the TOML override
 * lives here next to the parse that consumes it.
 */
export function serversPath(client: ClientName): readonly string[] {
  return configFormat(client) === "toml" ? ["mcp_servers"] : [...serversKey(client)];
}

/**
 * Walk the config document down the client's servers key path (see
 * serversPath). null at any step = the nesting is absent, which the
 * server-registered check reports — the walk never invents objects.
 */
export function serversObjectFor(config: ParsedConfig, client: ClientName): Record<string, unknown> | null {
  let node: unknown = config.parsed;
  for (const key of serversPath(client)) {
    if (typeof node !== "object" || node === null || Array.isArray(node)) return null;
    const next = (node as Record<string, unknown>)[key];
    if (next === undefined) return null;
    node = next;
  }
  if (typeof node !== "object" || node === null || Array.isArray(node)) return null;
  return node as Record<string, unknown>;
}

/** The basic-memory server entry under whatever key variant the config uses, with the key it was found at. */
export function findServerEntry(
  servers: Record<string, unknown>,
  client: ClientName,
): { key: string; entry: unknown } | null {
  for (const key of serverEntryKeys(client)) {
    if (servers[key] !== undefined) return { key, entry: servers[key] };
  }
  return null;
}

/**
 * Key variants real-world configs use for the basic-memory server. The
 * templates write `basic-memory`; codex.toml also documents the
 * `basic_memory` spelling (underscores). A registered server under any
 * accepted spelling satisfies server-registered.
 */
export function serverEntryKeys(client: ClientName): readonly string[] {
  return client === "codex" ? ["basic-memory", "basic_memory"] : ["basic-memory"];
}

/**
 * Extract the spawn plan from a server entry: [command, ...args]. Accepts
 * { command, args } (JSON clients) and TOML table shapes; command must be a
 * non-empty string. Anything else is structurally present but not spawnable —
 * the handshake check reports it as a failed handshake rather than guessing.
 */
export function entryCommand(entry: unknown): string[] | null {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
  const record = entry as Record<string, unknown>;
  if (typeof record.command !== "string" || record.command.trim().length === 0) return null;
  const args = record.args;
  if (args === undefined) return [record.command];
  if (!Array.isArray(args) || !args.every((arg): arg is string => typeof arg === "string")) return null;
  return [record.command, ...args];
}

/** Evidence shared by every mcp finding for one client. */
export function baseEvidence(
  client: ClientName,
  path: string | null,
): Record<string, EvidenceValue> {
  const evidence: Record<string, EvidenceValue> = { client };
  if (path !== null) evidence.path = path;
  return evidence;
}

/**
 * The merge plan a server-registered / command-canonical fix hands the fix
 * runner (FileEditPlan.entry, kind "merge"): where the servers object nests,
 * which key to write, and the entry to write there. The runner merges into
 * the parsed structure and writes back with a timestamped backup — neighbors
 * byte-identical (spec D2, fix-runner invariants).
 */
export interface ConfigMergePlan {
  format: "json" | "toml";
  /** Nesting path of the servers object, e.g. ["mcpServers"] or ["mcp_servers"]. */
  serversPath: readonly string[];
  /** The key the server entry is written under — always the canonical spelling. */
  name: string;
  server: { command: string; args: string[] };
}

/** The merge plan that installs or restores the canonical basic-memory entry. */
export function canonicalMergePlan(client: ClientName): ConfigMergePlan {
  return {
    format: configFormat(client),
    serversPath: serversPath(client),
    name: SERVER_NAME,
    server: canonicalEntry(),
  };
}

/**
 * The shared preamble of every check downstream of installed + config-parse
 * (server-registered, command-canonical, handshake): skip when the client is
 * not auditable on this machine or its config has a problem that
 * config-parse already owns as a finding; otherwise hand the ready pair.
 */
export type DownstreamState =
  | { kind: "skip"; reason: string }
  | { kind: "ready"; path: string; config: ParsedConfig };

export async function resolveForDownstreamChecks(client: ClientName, env: Environment): Promise<DownstreamState> {
  const detection = await detectClient(client, env);
  if (detection.status === "platform-unsupported") return { kind: "skip", reason: detection.reason };
  if (detection.status === "not-installed") {
    return { kind: "skip", reason: `${CLIENT_DISPLAY_NAMES[client]} is not installed — ${detection.reason}` };
  }
  const path = requireConfigPath(client, env);
  const read = await readClientConfig(client, env, path);
  if ("problem" in read) {
    return {
      kind: "skip",
      reason:
        `the config file has a problem (${read.problem.kind}) — reported by mcp.${client}.config-parse, ` +
        "so this check cannot run",
    };
  }
  return { kind: "ready", path, config: read.config };
}
