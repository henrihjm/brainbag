import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

/**
 * Operator-facing config for brainbag-bot, loaded from YAML.
 *
 * Keys deliberately stay snake_case to mirror the YAML file operators write
 * byte-for-byte — the permission doc cross-checks documented keys against this
 * interface, so any rename here must land in the doc (and vice versa).
 *
 * The `slack` and `discord` sections are validated here but consumed by the
 * adapter PRs. `allowlist`, `channels`, `recall`, and `cross_channel_recall`
 * drive the command core's permission gate.
 */

export const DEFAULT_CONFIG_PATH = '~/.config/brainbag-bot/config.yaml';
export const DEFAULT_TOKEN_FILE = '~/.config/brainbag-bot/api-token';
const DEFAULT_BIND = '127.0.0.1';
const DEFAULT_PORT = 8422;
export const DEFAULT_RECALL_TOP_N = 5;

/** Loopback addresses the API may ever bind to; anything else refuses to start. */
const LOOPBACK_BINDS = new Set(['127.0.0.1', '::1']);

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export interface DigestConfig {
  cadence: 'daily' | 'weekly';
  /** Required for weekly cadence; ignored for daily. */
  day?: Weekday;
  /** Hour of day, 0–23, in the operator's local time. */
  hour: number;
}

export interface ChannelConfig {
  platform: 'slack' | 'discord';
  id: string;
  /** Store folder (relative to store_path) this channel maps to. */
  folder: string;
  digest?: DigestConfig;
}

export interface BotConfig {
  /** Absolute, tilde-expanded path of the Markdown store. */
  store_path: string;
  api: {
    bind: string;
    port: number;
    token_file: string;
  };
  slack?: { app_token: string; bot_token: string };
  discord?: { bot_token: string };
  allowlist?: { slack_user_ids: string[]; discord_role_ids: string[] };
  channels?: ChannelConfig[];
  /** /recall tuning: hits shown per reply. Default DEFAULT_RECALL_TOP_N. */
  recall?: { top_n: number };
  /**
   * When true, /recall searches the whole store instead of only the channel's
   * mapped folder. Default false — the folder map is the access control (spec
   * permission table).
   */
  cross_channel_recall?: boolean;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * `${VAR}` references in string values resolve from the environment at load
 * time. An unset variable resolves to '' — sections then read as empty tokens
 * so the matching adapter reports "not configured" and stays offline instead of
 * blocking boot (spec failure table: a dead platform must not take the local
 * API down with it).
 */
export function interpolateEnv(
  value: string,
  env: Record<string, string | undefined>,
): string {
  return value.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g,
    (whole, name: string) => env[name] ?? '',
  );
}

/** Expand a leading `~` to the operator's home directory. */
export function expandHome(value: string, home: string): string {
  if (value === '~') return home;
  if (value.startsWith('~/')) return path.join(home, value.slice(2));
  return value;
}

/**
 * Config path precedence: explicit CLI flag, then BRAINBAG_BOT_CONFIG, then the
 * default location. Returns the unexpanded value — loadConfig expands `~`
 * itself, so tests can assert on the resolution choice without knowing $HOME.
 */
export function resolveConfigPath(
  cliPath: string | undefined,
  env: NodeJS.ProcessEnv,
): string {
  return cliPath ?? env['BRAINBAG_BOT_CONFIG'] ?? DEFAULT_CONFIG_PATH;
}

/** Text-only readFile seam so tests can inject without fs overload gymnastics. */
export type ReadFileText = (path: string, encoding: 'utf8') => Promise<string>;

/**
 * Load, interpolate, and validate the config file. `deps` is injectable for
 * tests; production callers pass nothing.
 */
export async function loadConfig(
  filePath: string,
  deps: {
    readFile?: ReadFileText;
    home?: string;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<BotConfig> {
  const readFile =
    deps.readFile ??
    (async (path: string, encoding: 'utf8') =>
      await fs.readFile(path, encoding));
  const home = deps.home ?? os.homedir();
  const env = deps.env ?? process.env;
  const resolvedPath = expandHome(filePath, home);
  let raw: string;
  try {
    raw = await readFile(resolvedPath, 'utf8');
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new ConfigError(
      `Could not read the config file at ${filePath} (${detail}). ` +
        `Create one, or point BRAINBAG_BOT_CONFIG at it.`,
    );
  }
  return validateConfig(parseYamlDocument(raw, filePath), { home, env });
}

function parseYamlDocument(raw: string, filePath: string): unknown {
  let parsed: unknown;
  try {
    parsed = parseYaml(raw);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new ConfigError(
      `Config file ${filePath} is not valid YAML: ${detail}`,
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new ConfigError(
      `Config file ${filePath} must contain a YAML mapping at the top level.`,
    );
  }
  return parsed;
}

/** Pure validator: takes parsed YAML, returns a typed config with paths expanded. */
export function validateConfig(
  raw: unknown,
  deps: { home: string; env: Record<string, string | undefined> },
): BotConfig {
  const source = requireRecord(raw, 'top-level config');
  const knownTop = [
    'store_path',
    'api',
    'slack',
    'discord',
    'allowlist',
    'channels',
    'recall',
    'cross_channel_recall',
  ];
  rejectUnknownKeys(source, knownTop, 'config');
  const storePath = requireNonEmptyString(source, 'store_path');
  if (/\$\{[A-Za-z_][A-Za-z0-9_]*\}/.test(storePath)) {
    throw new ConfigError(
      `store_path references an environment variable that is not set (${storePath}).`,
    );
  }
  const api = validateApiSection(source['api'], deps);
  return {
    store_path: expandHome(interpolateEnv(storePath, deps.env), deps.home),
    api,
    slack: validateSlackSection(source['slack'], deps.env),
    discord: validateDiscordSection(source['discord'], deps.env),
    allowlist: validateAllowlistSection(source['allowlist']),
    channels: validateChannelsSection(source['channels']),
    recall: validateRecallSection(source['recall']),
    cross_channel_recall: validateBooleanField(
      source['cross_channel_recall'],
      'cross_channel_recall',
    ),
  };
}

function validateApiSection(
  raw: unknown,
  deps: { home: string; env: Record<string, string | undefined> },
): BotConfig['api'] {
  if (raw === undefined) {
    return {
      bind: DEFAULT_BIND,
      port: DEFAULT_PORT,
      token_file: expandHome(DEFAULT_TOKEN_FILE, deps.home),
    };
  }
  const source = requireRecord(raw, 'api');
  rejectUnknownKeys(source, ['bind', 'port', 'token_file'], 'api');
  const bind = optionalString(source, 'bind') ?? DEFAULT_BIND;
  if (!LOOPBACK_BINDS.has(bind)) {
    throw new ConfigError(
      `api.bind must be a loopback address (${[...LOOPBACK_BINDS].join(' or ')}), got "${bind}". ` +
        `The vault API must never listen on a network-exposed address.`,
    );
  }
  const portRaw = source['port'] ?? DEFAULT_PORT;
  if (
    typeof portRaw !== 'number' ||
    !Number.isInteger(portRaw) ||
    portRaw < 0 ||
    portRaw > 65535
  ) {
    throw new ConfigError(
      `api.port must be an integer between 0 and 65535, got ${String(portRaw)}.`,
    );
  }
  const tokenFile = optionalString(source, 'token_file') ?? DEFAULT_TOKEN_FILE;
  return {
    bind,
    port: portRaw,
    token_file: expandHome(interpolateEnv(tokenFile, deps.env), deps.home),
  };
}

function validateSlackSection(
  raw: unknown,
  env: Record<string, string | undefined>,
): BotConfig['slack'] {
  if (raw === undefined) return undefined;
  const source = requireRecord(raw, 'slack');
  rejectUnknownKeys(source, ['app_token', 'bot_token'], 'slack');
  const appToken = interpolateEnv(
    requireNonEmptyString(source, 'app_token', 'slack.app_token'),
    env,
  );
  const botToken = interpolateEnv(
    requireNonEmptyString(source, 'bot_token', 'slack.bot_token'),
    env,
  );
  return { app_token: appToken, bot_token: botToken };
}

function validateDiscordSection(
  raw: unknown,
  env: Record<string, string | undefined>,
): BotConfig['discord'] {
  if (raw === undefined) return undefined;
  const source = requireRecord(raw, 'discord');
  rejectUnknownKeys(source, ['bot_token'], 'discord');
  return {
    bot_token: interpolateEnv(
      requireNonEmptyString(source, 'bot_token', 'discord.bot_token'),
      env,
    ),
  };
}

function validateAllowlistSection(raw: unknown): BotConfig['allowlist'] {
  if (raw === undefined) return undefined;
  const source = requireRecord(raw, 'allowlist');
  rejectUnknownKeys(
    source,
    ['slack_user_ids', 'discord_role_ids'],
    'allowlist',
  );
  return {
    slack_user_ids: optionalStringArray(source, 'slack_user_ids') ?? [],
    discord_role_ids: optionalStringArray(source, 'discord_role_ids') ?? [],
  };
}

function validateChannelsSection(raw: unknown): BotConfig['channels'] {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    throw new ConfigError('channels must be a list of channel mappings.');
  }
  return raw.map((entry, index) => {
    const source = requireRecord(entry, `channels[${index}]`);
    rejectUnknownKeys(
      source,
      ['platform', 'id', 'folder', 'digest'],
      `channels[${index}]`,
    );
    const folder = requireNonEmptyString(
      source,
      'folder',
      `channels[${index}].folder`,
    );
    assertStoreRelativeFolder(folder, `channels[${index}].folder`);
    const platform = requireNonEmptyString(
      source,
      'platform',
      `channels[${index}].platform`,
    );
    if (platform !== 'slack' && platform !== 'discord') {
      throw new ConfigError(
        `channels[${index}].platform must be "slack" or "discord", got "${platform}".`,
      );
    }
    return {
      platform,
      id: requireNonEmptyString(source, 'id', `channels[${index}].id`),
      folder,
      digest: validateDigest(source['digest'], `channels[${index}].digest`),
    };
  });
}

/**
 * The channel→folder map is the bot's access control, so a folder pointing
 * outside the store is refused at boot — before it can surprise anyone.
 */
function assertStoreRelativeFolder(folder: string, label: string): void {
  if (
    folder.startsWith('/') ||
    /^[A-Za-z]:[\\/]/.test(folder) ||
    folder.split(/[\\/]/).includes('..')
  ) {
    throw new ConfigError(
      `"${label}" must stay inside the store (got "${folder}"). ` +
        `Use a store-relative folder like "team/incidents".`,
    );
  }
}

function validateRecallSection(raw: unknown): BotConfig['recall'] {
  if (raw === undefined) return undefined;
  const source = requireRecord(raw, 'recall');
  rejectUnknownKeys(source, ['top_n'], 'recall');
  const topN = source['top_n'] ?? DEFAULT_RECALL_TOP_N;
  if (typeof topN !== 'number' || !Number.isInteger(topN) || topN < 1) {
    throw new ConfigError(
      `recall.top_n must be an integer of 1 or more, got ${String(topN)}.`,
    );
  }
  return { top_n: topN };
}

function validateBooleanField(
  value: unknown,
  label: string,
): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw new ConfigError(`"${label}" must be true or false.`);
  }
  return value;
}

function validateDigest(raw: unknown, label: string): DigestConfig | undefined {
  if (raw === undefined) return undefined;
  const source = requireRecord(raw, label);
  rejectUnknownKeys(source, ['cadence', 'day', 'hour'], label);
  const cadence = requireNonEmptyString(source, 'cadence', `${label}.cadence`);
  if (cadence !== 'daily' && cadence !== 'weekly') {
    throw new ConfigError(
      `${label}.cadence must be "daily" or "weekly", got "${cadence}".`,
    );
  }
  const hourRaw = requireNumber(source, 'hour', `${label}.hour`);
  if (!Number.isInteger(hourRaw) || hourRaw < 0 || hourRaw > 23) {
    throw new ConfigError(
      `${label}.hour must be an integer between 0 and 23, got ${hourRaw}.`,
    );
  }
  if (cadence === 'daily') {
    return { cadence, hour: hourRaw };
  }
  const day = requireNonEmptyString(source, 'day', `${label}.day`);
  if (!WEEKDAYS.includes(day as Weekday)) {
    throw new ConfigError(
      `${label}.day must be one of ${WEEKDAYS.join(', ')} for a weekly cadence, got "${day}".`,
    );
  }
  return { cadence, day: day as Weekday, hour: hourRaw };
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ConfigError(`${label} must be a mapping.`);
  }
  return value as Record<string, unknown>;
}

function rejectUnknownKeys(
  source: Record<string, unknown>,
  known: string[],
  label: string,
): void {
  for (const key of Object.keys(source)) {
    if (!known.includes(key)) {
      throw new ConfigError(
        `Unknown key "${key}" in ${label}. Known keys: ${known.join(', ')}. ` +
          `Check for typos — misspelled keys are otherwise silently ignored.`,
      );
    }
  }
}

function requireNonEmptyString(
  source: Record<string, unknown>,
  field: string,
  label: string = field,
): string {
  const value = source[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError(
      `"${label}" is required and must be a non-empty string.`,
    );
  }
  return value;
}

function requireNumber(
  source: Record<string, unknown>,
  field: string,
  label: string = field,
): number {
  const value = source[field];
  if (typeof value !== 'number') {
    throw new ConfigError(`"${label}" is required and must be a number.`);
  }
  return value;
}

function optionalString(
  source: Record<string, unknown>,
  field: string,
  label: string = field,
): string | undefined {
  const value = source[field];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new ConfigError(`"${label}" must be a string.`);
  }
  return value;
}

function optionalStringArray(
  source: Record<string, unknown>,
  field: string,
  label: string = field,
): string[] | undefined {
  const value = source[field];
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.some((entry) => typeof entry !== 'string')
  ) {
    throw new ConfigError(`"${label}" must be a list of strings.`);
  }
  return value as string[];
}
