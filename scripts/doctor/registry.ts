// Check registry — the single registration point (spec: "Check registry").
// One module per category (mcp/, store/, env/, sys/) registers its pure check
// functions here; the audit-matrix fixture (later wave) is this registry's
// mirror, with a bidirectional drift test gating CI.
//
// The scaffold registers nothing: check families land in later waves, and the
// CLI shell honestly reports the zero-check state until they do.

import type { Check } from "./types.ts";

const registered = new Map<string, Check>();

/** Register a check; duplicate ids are a wiring bug, not a runtime condition. */
export function registerCheck(check: Check): void {
  if (registered.has(check.id)) {
    throw new Error(`check id already registered: ${check.id}`);
  }
  registered.set(check.id, check);
}

export function getChecks(): readonly Check[] {
  return [...registered.values()];
}

/** Test seam: empty the registry between tests. */
export function clearChecks(): void {
  registered.clear();
}
