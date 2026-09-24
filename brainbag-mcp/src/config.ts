import { mkdirSync, statSync, type Stats } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { resolveStorePath } from "./store.js";

const EnvSchema = z.object({
  BRAINBAG_STORE: z.string().min(1).optional(),
  BRAINBAG_STATE: z.string().min(1).optional(),
  BRAINBAG_NOTES_DIR: z.string().optional(),
});

/** Resolved startup configuration. */
export interface BrainbagConfig {
  /** The shared upstream-grammar Markdown store (default `~/basic-memory`). */
  storeDir: string;
  /** brainbag-private state: audit trail, templates (default `~/brainbag`). */
  stateDir: string;
  /**
   * Store-relative directory new notes land in ("" = store root),
   * `BRAINBAG_NOTES_DIR`-overridable. Always inside the store: a note
   * outside it would leave the one shared graph.
   */
  notesDir: string;
}

/**
 * Startup configuration failure. The message always names the env var and the
 * exact fix, so the client operator can act on it directly.
 */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const DEFAULT_STORE = "~/basic-memory";
const DEFAULT_STATE = "~/brainbag";

/** Expand a leading `~` against the given home directory. */
export function expandTilde(input: string, home: string): string {
  if (input === "~") {
    return home;
  }
  if (input.startsWith("~/")) {
    return path.join(home, input.slice(2));
  }
  return input;
}

function statOrNull(target: string): Stats | undefined {
  try {
    return statSync(target);
  } catch {
    return undefined;
  }
}

/**
 * Resolve `BRAINBAG_NOTES_DIR` to a normalized store-relative directory
 * ("" = store root). Must stay inside the store — absolute paths, `..`
 * escapes, and hidden segments are refused at startup, naming the var and
 * the fix.
 */
function resolveNotesDir(raw: string | undefined, storeDir: string): string {
  if (raw === undefined) {
    return "";
  }
  const normalized = path
    .posix.normalize(raw.trim().replaceAll("\\", "/"))
    .replace(/\/+$/, "");
  if (normalized === ".") {
    return "";
  }
  try {
    resolveStorePath(storeDir, `${normalized}/probe.md`);
  } catch (error) {
    throw new ConfigError(
      `brainbag-mcp: BRAINBAG_NOTES_DIR must be a directory inside the store, got ${JSON.stringify(raw)}: ` +
        `${error instanceof Error ? error.message : String(error)}. ` +
        `Fix: set BRAINBAG_NOTES_DIR to a store-relative directory (e.g. "notes") or unset it to write notes at the store root.`,
    );
  }
  return normalized;
}

/**
 * Resolve and validate startup configuration from the environment.
 *
 * Fail-fast contract: a missing or invalid store aborts startup with a message
 * naming BRAINBAG_STORE and the fix. The state directory is brainbag-owned, so
 * it is created (recursively) on boot.
 */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): BrainbagConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(
      `brainbag-mcp: invalid environment variables: ${parsed.error.message}`,
    );
  }

  const storeDir = expandTilde(parsed.data.BRAINBAG_STORE ?? DEFAULT_STORE, home);
  const stateDir = expandTilde(parsed.data.BRAINBAG_STATE ?? DEFAULT_STATE, home);

  const storeStat = statOrNull(storeDir);
  if (storeStat === undefined) {
    throw new ConfigError(
      `brainbag-mcp: store directory not found at ${storeDir}. ` +
        `Fix: create it with \`mkdir -p ${storeDir}\`, or set BRAINBAG_STORE to your existing Basic Memory store (default: ${DEFAULT_STORE}).`,
    );
  }
  if (!storeStat.isDirectory()) {
    throw new ConfigError(
      `brainbag-mcp: BRAINBAG_STORE must be a directory, but ${storeDir} is not. ` +
        `Fix: set BRAINBAG_STORE to the store directory.`,
    );
  }

  // Pure validation first, side effects last: a bad BRAINBAG_NOTES_DIR must
  // fail before the state directory is created.
  const notesDir = resolveNotesDir(parsed.data.BRAINBAG_NOTES_DIR, storeDir);

  try {
    // brainbag owns its state directory: create it when missing, including
    // nested paths. A file at the path surfaces here as the underlying error.
    mkdirSync(stateDir, { recursive: true });
  } catch (error) {
    throw new ConfigError(
      `brainbag-mcp: cannot create state directory at ${stateDir} (BRAINBAG_STATE): ` +
        `${error instanceof Error ? error.message : String(error)}. ` +
        `Fix: point BRAINBAG_STATE at a writable path (default: ${DEFAULT_STATE}).`,
    );
  }

  return { storeDir, stateDir, notesDir };
}
