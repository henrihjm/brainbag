// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { homedir } from "node:os";
import path from "node:path";

export interface LocalApiConfig {
  port: number;
  vaultPath: string;
  tokenPath: string;
}

export const DEFAULT_PORT = 7741;

/** Replace a leading `~` with the user's home directory. */
export function expandHome(p: string): string {
  if (p === "~") return homedir();
  if (p.startsWith("~/")) return path.join(homedir(), p.slice(2));
  return p;
}

interface ParsedArgs {
  flags: Map<string, string>;
  help: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string>();
  let help = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === "--help" || arg === "-h") {
      help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new ConfigError(`unexpected argument: ${arg}`);
    }
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const value = eq === -1 ? argv[++i] : arg.slice(eq + 1);
    if (value === undefined || value === "") {
      throw new ConfigError(`flag ${name} requires a value`);
    }
    flags.set(name, value);
  }
  return { flags, help };
}

export class ConfigError extends Error {}

export function usage(): string {
  return [
    "brainbag local-api — loopback-only note API over the basic-memory vault",
    "",
    "Usage: pnpm -C local-api start [--port N] [--vault DIR] [--token-path FILE]",
    "",
    "  --port N        Listen port (default 7741). Env: BRAINBAG_PORT.",
    "  --vault DIR     Vault directory (default ~/basic-memory). Env: BRAINBAG_VAULT.",
    "  --token-path F  Bearer token file (default ~/.brainbag/local-api-token).",
    "                  Env: BRAINBAG_TOKEN_PATH.",
  ].join("\n");
}

/**
 * Config from CLI flags over environment over defaults, in that order.
 * Throws ConfigError on anything unrecognised or unparsable — a misconfigured
 * server must fail loudly at boot, not surprise the extension later.
 */
export function parseConfig(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): LocalApiConfig {
  const { flags, help } = parseArgs(argv);
  if (help) throw new ConfigError(usage());

  const portRaw = flags.get("--port") ?? env["BRAINBAG_PORT"];
  let port = DEFAULT_PORT;
  if (portRaw !== undefined) {
    const parsed = Number.parseInt(portRaw, 10);
    if (
      Number.isNaN(parsed) ||
      parsed < 1 ||
      parsed > 65535 ||
      String(parsed) !== portRaw
    ) {
      throw new ConfigError(`invalid port: ${portRaw}`);
    }
    port = parsed;
  }

  const vaultPath = expandHome(
    flags.get("--vault") ?? env["BRAINBAG_VAULT"] ?? "~/basic-memory",
  );
  const tokenPath = expandHome(
    flags.get("--token-path") ??
      env["BRAINBAG_TOKEN_PATH"] ??
      "~/.brainbag/local-api-token",
  );

  return { port, vaultPath, tokenPath };
}
