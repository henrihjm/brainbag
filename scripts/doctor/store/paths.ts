// Store-root derivation and the shared missing-store guard. Every store
// check starts here: `~/basic-memory` missing or unreadable is one
// store.present error, and the other five checks skip with a reason instead
// of piling duplicate findings onto an absent store (spec: store.present row).

import type { CheckResult, Environment } from "../types.ts";

/** Display form of the store root — every store finding's evidence uses it. */
export const STORE_DISPLAY_ROOT = "~/basic-memory";

/**
 * The store directory under the (possibly --home-overridden) home. Pure
 * string derivation — forward slashes on both supported platforms, no
 * node:path import needed inside check modules.
 */
export function storeRoot(env: Environment): string {
  return `${env.home.replace(/\/+$/, "")}/basic-memory`;
}

/** True when the store directory exists and is readable. */
export async function storePresent(env: Environment): Promise<boolean> {
  const s = await env.stat(storeRoot(env));
  return s.exists && s.readable;
}

/**
 * Shared guard: null when the store is present and the caller should run,
 * or a skip result when it is not. The skip names store.present so the
 * report reads as one causal chain rather than five unrelated skips.
 */
export async function skipUnlessStorePresent(env: Environment): Promise<CheckResult | null> {
  if (await storePresent(env)) return null;
  return {
    findings: [],
    skipped: {
      reason: `${STORE_DISPLAY_ROOT} is missing or unreadable — the store.present finding covers it`,
    },
  };
}
