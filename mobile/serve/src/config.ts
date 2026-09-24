import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Bind address. Loopback is a hard invariant (spec acceptance criterion 6):
 * the vault is exposed to the tailnet only through `tailscale serve` fronting
 * this port, never by binding a wider interface here.
 */
export const DEFAULT_HOST = "127.0.0.1";

export interface ServeConfig {
  readonly host: typeof DEFAULT_HOST;
  readonly port: number;
  readonly vaultRoot: string;
  readonly journalPath: string;
  /** Optional directory of the built PWA bundle to serve statically. */
  readonly staticRoot: string | null;
  readonly mcpPort: number;
  readonly searchTimeoutMs: number;
}

function intFromEnv(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServeConfig {
  return {
    host: DEFAULT_HOST,
    port: intFromEnv(env.BRAINBAG_PORT, 8788),
    vaultRoot: resolve(
      env.BRAINBAG_VAULT_ROOT ?? join(homedir(), "basic-memory"),
    ),
    journalPath: resolve(
      env.BRAINBAG_JOURNAL_PATH ??
        join(homedir(), ".brainbag", "serve", "capture-journal.json"),
    ),
    staticRoot: env.BRAINBAG_STATIC_DIR
      ? resolve(env.BRAINBAG_STATIC_DIR)
      : null,
    mcpPort: intFromEnv(env.BRAINBAG_MCP_PORT, 8000),
    searchTimeoutMs: intFromEnv(env.BRAINBAG_SEARCH_TIMEOUT_MS, 30_000),
  };
}
