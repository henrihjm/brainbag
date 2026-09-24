// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Candidate directories searched in order — the installer's uv tool target
 * first, then Homebrew on both architectures. Launcher-spawned processes see a
 * minimal PATH, so resolution lives here, never in a shell profile.
 */
export const PATH_CANDIDATES = [
  "~/.local/bin", // uv tool install target — the installer's default
  "/opt/homebrew/bin", // Homebrew (Apple Silicon)
  "/usr/local/bin", // Homebrew (Intel) / manual installs
] as const;

/** Raised when no `bm` binary can be located. `searchedPaths` names what was probed. */
export class BmNotFoundError extends Error {
  readonly searchedPaths: readonly string[];

  constructor(searchedPaths: readonly string[]) {
    super(
      `bm not found — searched: ${searchedPaths.join(", ")}. ` +
        "Install basic-memory (uv tool install basic-memory) or point the “bm binary path” preference at it.",
    );
    this.name = "BmNotFoundError";
    this.searchedPaths = searchedPaths;
  }
}

export type PathExists = (path: string) => Promise<boolean>;

async function executableExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Expand a leading `~` to the user's home directory. */
export function expandTilde(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

export interface ResolveOptions {
  /** Injectable existence probe — tests stub this; production checks X_OK. */
  exists?: PathExists;
}

/**
 * Resolve the `bm` binary: an explicit preference wins outright; otherwise
 * PATH_CANDIDATES are probed in order. The returned path is absolute.
 */
export async function resolveBm(
  explicitPath?: string,
  options: ResolveOptions = {},
): Promise<string> {
  const exists = options.exists ?? executableExists;

  const override = explicitPath?.trim();
  if (override) {
    const resolved = expandTilde(override);
    if (await exists(resolved)) return resolved;
    // An explicit override that is missing is a misconfiguration, not a
    // fallback trigger — surface it instead of silently probing other paths.
    throw new BmNotFoundError([override]);
  }

  const searched: string[] = [];
  for (const candidate of PATH_CANDIDATES) {
    const display = join(candidate, "bm");
    const bin = expandTilde(display);
    searched.push(display);
    if (await exists(bin)) return bin;
  }
  throw new BmNotFoundError(searched);
}
