/**
 * Configuration for the brainbag capture CLI.
 *
 * Layering: spec defaults < ~/.config/brainbag/config.toml < runtime
 * overrides. The default path honors $XDG_CONFIG_HOME, falling back to
 * ~/.config/brainbag/config.toml (the spec default).
 *
 * Store-path rule (AGENTS.md): the store lives outside this repo and must
 * never be resolved repo-relative. Config paths are therefore absolute or
 * '~/'-expanded at load time — a relative store path is a hard error, not a
 * silent guess against the current working directory.
 */

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";
import { parse as parseToml } from "smol-toml";

/** Shape of the runtime config every capture stage reads. */
export interface Config {
  store: {
    /** Absolute path to the Basic Memory store, '~/' expanded at load time. */
    path: string;
    /** Store-relative inbox folder — the inbox lives inside the store. */
    inbox: string;
  };
  filing: {
    /** Captures below this confidence (0..1) route to the inbox. */
    confidenceThreshold: number;
    /** Append to an existing note instead of creating near-duplicates. */
    dedupe: boolean;
    /** Title-similarity threshold (0..1) for a dedupe match. */
    dedupeSimilarity: number;
  };
  clipboard: {
    /** Pasteboard command, macOS-first ("pbpaste"); per-OS adapters later. */
    command: string;
  };
  poller: {
    imapHost: string;
    imapPort: number;
    /** Polled mailbox — on Gmail, labels are folders ("[Gmail]/brainbag"). */
    mailbox: string;
    /** Optional subject tag for servers without label folders; "" disables. */
    subjectTag: string;
    pollIntervalSeconds: number;
    /** Absolute path of the poller UID state file, '~/' expanded at load. */
    stateFile: string;
  };
}

/**
 * Spec defaults, exactly as the config template documents them. `~/` paths
 * stay raw here; loadConfig() expands them against the real home directory.
 */
export const DEFAULT_CONFIG: Config = {
  store: { path: "~/basic-memory", inbox: "inbox" },
  filing: { confidenceThreshold: 0.62, dedupe: true, dedupeSimilarity: 0.85 },
  clipboard: { command: "pbpaste" },
  poller: {
    imapHost: "imap.gmail.com",
    imapPort: 993,
    mailbox: "[Gmail]/brainbag",
    subjectTag: "#brainbag",
    pollIntervalSeconds: 60,
    stateFile: "~/.local/state/brainbag/poll-uids.json",
  },
};

/** Partial config layer, e.g. `{ filing: { confidenceThreshold: 0.7 } }`. */
export type ConfigOverride = { [K in keyof Config]?: Partial<Config[K]> };

/** A layer read from a config.toml file before validation. */
type PartialConfig = ConfigOverride;

/** Config problems are always actionable: the message names the file or key. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Snake_case config.toml keys → camelCase Config fields, with value kinds. */
const SECTION_FIELDS: Record<SectionName, Record<string, { key: string; kind: "string" | "number" | "boolean" }>> = {
  store: {
    path: { key: "path", kind: "string" },
    inbox: { key: "inbox", kind: "string" },
  },
  filing: {
    confidence_threshold: { key: "confidenceThreshold", kind: "number" },
    dedupe: { key: "dedupe", kind: "boolean" },
    dedupe_similarity: { key: "dedupeSimilarity", kind: "number" },
  },
  clipboard: {
    command: { key: "command", kind: "string" },
  },
  poller: {
    imap_host: { key: "imapHost", kind: "string" },
    imap_port: { key: "imapPort", kind: "number" },
    mailbox: { key: "mailbox", kind: "string" },
    subject_tag: { key: "subjectTag", kind: "string" },
    poll_interval_seconds: { key: "pollIntervalSeconds", kind: "number" },
    state_file: { key: "stateFile", kind: "string" },
  },
};

const SECTIONS = ["store", "filing", "clipboard", "poller"] as const;
type SectionName = (typeof SECTIONS)[number];

function isSectionName(value: string): value is SectionName {
  return (SECTIONS as readonly string[]).includes(value);
}

/** Resolve the default config file location. */
export function defaultConfigPath(
  env: { XDG_CONFIG_HOME?: string | undefined } = process.env,
): string {
  const xdg = env.XDG_CONFIG_HOME?.trim();
  if (xdg !== undefined && xdg.length > 0) return join(xdg, "brainbag", "config.toml");
  return join(homedir(), ".config", "brainbag", "config.toml");
}

/**
 * Expand a config path to an absolute one: bare `~` and `~/…` resolve against
 * homeDir, absolute paths pass through, and relative paths are rejected —
 * resolving them against the cwd would make behavior depend on where the
 * CLI was invoked from, and AGENTS.md forbids repo-relative store paths.
 */
export function expandHomePath(raw: string, homeDir: string, label: string): string {
  const value = raw.trim();
  if (value.length === 0) throw new ConfigError(`${label}: must be a non-empty path`);
  if (value === "~") return homeDir;
  if (value.startsWith("~/")) return join(homeDir, value.slice(2));
  if (value.startsWith("~")) {
    throw new ConfigError(`${label}: '${value}' — '~user' paths are not supported; use '~/' or an absolute path`);
  }
  if (isAbsolute(value)) return normalize(value);
  throw new ConfigError(
    `${label}: '${value}' must be an absolute path or start with '~/' — relative paths are rejected so the ` +
      "store and state files never silently resolve against the working directory (AGENTS.md keeps the store out of the repo)",
  );
}

export interface LoadConfigOptions {
  /**
   * Explicit config file path (the global --config flag). A missing file is
   * an error here, unlike the default path, whose absence means "defaults".
   */
  configPath?: string;
  /** Home directory used for '~/' expansion; defaults to os.homedir(). */
  homeDir?: string;
  /** Highest-precedence layer, merged over file values and defaults. */
  overrides?: ConfigOverride;
}

/**
 * Load the effective config: defaults < config.toml < overrides. The returned
 * store.path and poller.stateFile are absolute and validated; an invalid
 * file throws ConfigError rather than falling back silently — a config the
 * user wrote on purpose must not be quietly ignored.
 */
export async function loadConfig(options: LoadConfigOptions = {}): Promise<Config> {
  const homeDir = options.homeDir ?? homedir();
  const explicitPath = options.configPath !== undefined;
  const filePath = options.configPath ?? defaultConfigPath();

  let fileText: string | undefined;
  try {
    fileText = await readFile(filePath, "utf8");
  } catch (err) {
    if (hasErrorCode(err, "ENOENT")) {
      if (explicitPath) throw new ConfigError(`config file not found: ${filePath}`);
    } else {
      throw err;
    }
  }

  const fromFile = fileText === undefined ? {} : parseFileConfig(fileText, filePath);
  const merged = mergeConfig(DEFAULT_CONFIG, fromFile, options.overrides ?? {});
  return finalizeConfig(merged, homeDir);
}

/** Check a caught error for a Node.js fs error code. */
function hasErrorCode(err: unknown, code: string): err is { code: string } {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: unknown }).code === code;
}

/** Merge layer-wise; sections are flat, so a spread per section is total. */
function mergeConfig(base: Config, file: PartialConfig, overrides: ConfigOverride): Config {
  return {
    store: { ...base.store, ...file.store, ...overrides.store },
    filing: { ...base.filing, ...file.filing, ...overrides.filing },
    clipboard: { ...base.clipboard, ...file.clipboard, ...overrides.clipboard },
    poller: { ...base.poller, ...file.poller, ...overrides.poller },
  };
}

/** Parse + structure-check a config.toml text against the documented keys. */
function parseFileConfig(text: string, filePath: string): PartialConfig {
  let parsed: unknown;
  try {
    parsed = parseToml(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ConfigError(`invalid TOML in ${filePath}: ${detail}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ConfigError(`invalid config in ${filePath}: expected a top-level table`);
  }

  const result: PartialConfig = {};
  for (const [section, sectionValue] of Object.entries(parsed)) {
    if (!isSectionName(section)) {
      throw new ConfigError(
        `unknown section "${section}" in ${filePath} — expected one of: ${SECTIONS.join(", ")}`,
      );
    }
    if (typeof sectionValue !== "object" || sectionValue === null || Array.isArray(sectionValue)) {
      throw new ConfigError(`section [${section}] in ${filePath} must be a table`);
    }
    const fields = SECTION_FIELDS[section];
    const mapped: Record<string, unknown> = {};
    for (const [tomlKey, tomlValue] of Object.entries(sectionValue)) {
      const field = fields[tomlKey];
      if (field === undefined) {
        throw new ConfigError(
          `unknown key "${section}.${tomlKey}" in ${filePath} — valid keys: ${Object.keys(fields).join(", ")}`,
        );
      }
      if (typeof tomlValue !== field.kind) {
        throw new ConfigError(
          `${section}.${tomlKey} in ${filePath} must be a ${field.kind} (got ${describeValue(tomlValue)})`,
        );
      }
      mapped[field.key] = tomlValue;
    }
    result[section] = mapped;
  }
  return result;
}

function describeValue(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** Final validation + '~/' expansion on the merged config. */
function finalizeConfig(config: Config, homeDir: string): Config {
  const storePath = expandHomePath(config.store.path, homeDir, "store.path");
  const inbox = requireInboxPath(config.store.inbox);
  const confidenceThreshold = requireRange(
    config.filing.confidenceThreshold,
    "filing.confidence_threshold",
    0,
    1,
  );
  const dedupeSimilarity = requireRange(config.filing.dedupeSimilarity, "filing.dedupe_similarity", 0, 1);
  if (typeof config.filing.dedupe !== "boolean") {
    throw new ConfigError("filing.dedupe must be a boolean");
  }
  const command = requireNonEmpty(config.clipboard.command, "clipboard.command");
  const imapHost = requireNonEmpty(config.poller.imapHost, "poller.imap_host");
  const imapPort = requirePort(config.poller.imapPort, "poller.imap_port");
  const mailbox = requireNonEmpty(config.poller.mailbox, "poller.mailbox");
  const subjectTag = requireString(config.poller.subjectTag, "poller.subject_tag"); // "" disables tag matching
  const pollIntervalSeconds = requireMin(config.poller.pollIntervalSeconds, "poller.poll_interval_seconds", 1);
  const stateFile = expandHomePath(config.poller.stateFile, homeDir, "poller.state_file");

  return {
    store: { path: storePath, inbox },
    filing: { confidenceThreshold, dedupe: config.filing.dedupe, dedupeSimilarity },
    clipboard: { command },
    poller: { imapHost, imapPort, mailbox, subjectTag, pollIntervalSeconds, stateFile },
  };
}

function requireString(value: string, label: string): string {
  if (typeof value !== "string") throw new ConfigError(`${label}: must be a string`);
  return value;
}

function requireNonEmpty(value: string, label: string): string {
  const trimmed = requireString(value, label).trim();
  if (trimmed.length === 0) throw new ConfigError(`${label}: must be a non-empty string`);
  return trimmed;
}

function requireRange(value: number, label: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new ConfigError(`${label}: must be a number between ${min} and ${max} (got ${String(value)})`);
  }
  return value;
}

function requireMin(value: number, label: string, min: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min) {
    throw new ConfigError(`${label}: must be a number >= ${min} (got ${String(value)})`);
  }
  return value;
}

function requirePort(value: number, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 65535) {
    throw new ConfigError(`${label}: must be an integer between 1 and 65535 (got ${String(value)})`);
  }
  return value;
}

/** The inbox is a folder inside the store — never absolute, never escaping. */
function requireInboxPath(value: string): string {
  const inbox = requireNonEmpty(value, "store.inbox");
  if (isAbsolute(inbox) || inbox.startsWith("~")) {
    throw new ConfigError(`store.inbox: '${inbox}' must be a store-relative folder — the inbox lives inside the store`);
  }
  if (inbox.split(/[\\/]/).includes("..")) {
    throw new ConfigError(`store.inbox: '${inbox}' must stay inside the store (no '..' segments)`);
  }
  return inbox;
}
