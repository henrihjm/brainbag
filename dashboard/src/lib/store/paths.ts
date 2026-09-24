import fs from "node:fs";
import path from "node:path";
import { StoreError } from "./errors";

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + path.sep);
}

function realpathOrNull(p: string): string | null {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

/**
 * Resolve a store-relative path and refuse anything that escapes the store
 * root. Two checks: lexical (`../` and absolute-path traversal) and realpath
 * (a symlink inside the store pointing outside it). Both throw
 * PATH_OUTSIDE_STORE — tested, never a 500.
 */
export function resolveInsideStore(storeRoot: string, relativePath: string): string {
  const root = path.resolve(storeRoot);
  const abs = path.resolve(root, relativePath);

  if (!isInside(root, abs)) {
    throw new StoreError("PATH_OUTSIDE_STORE", `Path escapes the store root: ${relativePath}`);
  }

  const rootReal = realpathOrNull(root);
  // A store root that does not exist yet cannot contain a symlink — the
  // lexical check is all we can (and need to) do. create() mkdir -p's it.
  if (rootReal === null) return abs;

  // Walk up to the deepest ancestor that exists and verify it stays inside the
  // store's real path — this is what catches symlink escapes.
  let probe = abs;
  while (probe !== path.dirname(probe)) {
    const real = realpathOrNull(probe);
    if (real) {
      if (!isInside(rootReal, real)) {
        throw new StoreError("PATH_OUTSIDE_STORE", `Path resolves outside the store root: ${relativePath}`);
      }
      break;
    }
    probe = path.dirname(probe);
  }

  return abs;
}
