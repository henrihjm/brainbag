// Per-client MCP config facts — the disk paths from configs/README.md and the
// six templates, in one place. The withHome fixture builder writes client
// configs from these definitions; the mcp checks (later wave) read the same
// paths back. Keeping both sides on one module is what stops fixture and
// check from drifting apart.
//
// ChatGPT is deliberately absent: it connects over HTTPS to a hosted endpoint
// (configs/chatgpt.md) — there is no local config file to fixture.

import type { Platform } from "./types.ts";

/** The five stdio clients the doctor audits with local config files. */
export type ClientName = "claude-desktop" | "claude-code" | "cursor" | "codex" | "vscode";

/** Human names as the configs/ templates and matrix titles use them. */
export const CLIENT_DISPLAY_NAMES: Readonly<Record<ClientName, string>> = {
  "claude-desktop": "Claude Desktop",
  "claude-code": "Claude Code",
  cursor: "Cursor",
  codex: "Codex CLI",
  vscode: "VS Code",
};

/** The server name every client config registers the canonical entry under. */
export const SERVER_NAME = "basic-memory";

/**
 * What the user must do after the doctor (or its --fix) writes a client
 * config, so the finding can say it — clients read MCP config at startup.
 */
export const RESTART_HINTS: Readonly<Record<ClientName, string>> = {
  "claude-desktop": "restart Claude Desktop to pick up the new config",
  "claude-code": "restart the Claude Code session to pick up the new config",
  cursor: "restart Cursor (or reload its window) to pick up the new config",
  codex: "restart the Codex CLI to pick up the new config",
  vscode: "reload the VS Code window to pick up the new config",
};

export const CLIENT_NAMES: readonly ClientName[] = [
  "claude-desktop",
  "claude-code",
  "cursor",
  "codex",
  "vscode",
];

/**
 * The one canonical server command, required verbatim everywhere
 * ("--prerelease=allow on EVERY uv/uvx command"). Pinned against install.sh
 * and the configs/ templates by the audit-matrix wave's repo-drift guard.
 */
export const CANONICAL_COMMAND = ["uvx", "--prerelease=allow", "basic-memory", "mcp"] as const;

/** Server entry as it appears in a client config (JSON object or TOML table pair). */
export interface ServerEntry {
  command: string;
  args: string[];
}

/** The exact entry the configs/ templates install. */
export function canonicalEntry(): ServerEntry {
  return { command: CANONICAL_COMMAND[0], args: CANONICAL_COMMAND.slice(1) };
}

/** The drift the matrix's command-canonical check exists for: --prerelease=allow lost. */
export function driftedEntry(): ServerEntry {
  return { command: "uvx", args: ["basic-memory", "mcp"] };
}

/**
 * Home-relative config file path per platform (the paths the templates'
 * headers document). null = no documented path for this platform — the doctor
 * skips Claude Desktop on Linux rather than guess (spec D7). VS Code's
 * settings live in the per-platform User settings directory; the template
 * documents the file as "mcp.json reached via User Settings (JSON)".
 */
export function configPath(client: ClientName, platform: Platform): string | null {
  switch (client) {
    case "claude-desktop":
      return platform === "darwin"
        ? "Library/Application Support/Claude/claude_desktop_config.json"
        : null;
    case "claude-code":
      return ".claude.json";
    case "cursor":
      return ".cursor/mcp.json";
    case "codex":
      return ".codex/config.toml";
    case "vscode":
      return platform === "darwin"
        ? "Library/Application Support/Code/User/mcp.json"
        : ".config/Code/User/mcp.json";
  }
}

/** Wire format of the client's config file. */
export type ConfigFormat = "json" | "toml";

export function configFormat(client: ClientName): ConfigFormat {
  return client === "codex" ? "toml" : "json";
}

/**
 * Which config key nests the server entry. Four clients use the mcpServers
 * object (Claude Desktop and Claude Code raw JSON, Cursor, and — per its
 * template — VS Code under "mcp" → "servers"); Codex uses a TOML table.
 */
export function serversKey(client: ClientName): readonly string[] {
  return client === "vscode" ? ["mcp", "servers"] : ["mcpServers"];
}

/**
 * States a fixture client's config can be in. They map onto the audit
 * matrix's per-client triggers: absent → installed reports info and the rest
 * skip; no-config/unparseable → config-parse errors; no-server →
 * server-registered errors; drifted → command-canonical warns; canonical →
 * healthy.
 */
export type ClientVariant = "absent" | "no-config" | "unparseable" | "no-server" | "canonical" | "drifted";

/** Neighbor entry baked into dirty-state fixtures so fix-safety tests can assert merge behavior. */
const NEIGHBOR_ENTRY: ServerEntry = { command: "other-tool", args: ["--neighbor"] };

/**
 * Full file content for a client config in the given variant. canonical is
 * template-exact; no-server and drifted carry a neighbor entry (a real-world
 * config is never alone in the file) so later tests can assert the doctor
 * merges around it instead of rewriting the file.
 */
export function configContent(client: ClientName, variant: ClientVariant): string {
  switch (variant) {
    case "absent":
    case "no-config":
      // Nothing on disk — the builder creates no file for these states.
      return "";
    case "unparseable":
      return configFormat(client) === "toml"
        ? "[mcp_servers.basic-memory\ncommand =\n" // unclosed table header, dangling value
        : '{"mcpServers": {\n'; // truncated JSON
    case "no-server":
      return render(client, null, true);
    case "canonical":
      return render(client, canonicalEntry(), false);
    case "drifted":
      return render(client, driftedEntry(), true);
  }
}

function render(client: ClientName, entry: ServerEntry | null, withNeighbor: boolean): string {
  return configFormat(client) === "toml" ? renderToml(entry, withNeighbor) : renderJson(client, entry, withNeighbor);
}

function renderJson(client: ClientName, entry: ServerEntry | null, withNeighbor: boolean): string {
  const servers: Record<string, ServerEntry> = {};
  if (entry !== null) servers["basic-memory"] = entry;
  if (withNeighbor) servers["other-server"] = NEIGHBOR_ENTRY;
  const root: Record<string, unknown> = {};
  // Walk the servers key path ("mcpServers" or "mcp" → "servers") and nest.
  const keys = serversKey(client);
  let node = root;
  for (const key of keys.slice(0, -1)) {
    const next: Record<string, unknown> = {};
    node[key] = next;
    node = next;
  }
  node[keys[keys.length - 1]] = servers;
  return `${JSON.stringify(root, null, 2)}\n`;
}

function renderToml(entry: ServerEntry | null, withNeighbor: boolean): string {
  // Neighbor table first: the doctor's fix must merge the basic-memory table
  // in, never rewrite the file around it.
  let out = withNeighbor ? '# codex config\n[other]\nsetting = "value"\n\n' : "";
  if (entry !== null) {
    // Spaced separators match the configs/codex.md template byte-for-byte.
    out += `[mcp_servers.basic-memory]\ncommand = "${entry.command}"\nargs = [${entry.args.map((arg) => JSON.stringify(arg)).join(", ")}]\n`;
  }
  return out;
}
