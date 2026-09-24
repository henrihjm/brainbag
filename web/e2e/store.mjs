// Fixture-store management for the e2e suite. The committed fixture store
// (crates/brainbag-core/fixtures) is copied to a temp dir so tests that write
// (keyboard save, capture) never dirty the repo copy, and mtimes are
// normalized to fixed dates so screenshot baselines stay stable across
// machines — note rows and the health panel render the file mtime.
//
// No side effects on import (serve.mjs is the one that starts the server).
import { cpSync, existsSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const FIXTURES = join(REPO_ROOT, "crates", "brainbag-core", "fixtures");
export const PORT = Number(process.env.BB_E2E_PORT ?? 7788);
export const TOKEN = process.env.BB_E2E_TOKEN ?? "e2e-fixture-token";
export const STORE = process.env.BB_E2E_STORE ?? `/tmp/bb-e2e-store-${PORT}`;

// Canonical mtimes: everything fresh, stale-note.md older than the 90-day
// default threshold so the health panel always has a stale finding. Dates
// chosen to stay "fresh"/"stale" for months of CI runs from 2026-09.
const FRESH_MTIME = new Date("2026-08-15T12:00:00Z");
const STALE_MTIME = new Date("2026-01-15T12:00:00Z");

/** Set every Markdown file's mtime to the canonical date for its role. */
export function normalizeMtimes(storeDir) {
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(".md")) {
        const atime = statSync(full).atime;
        utimesSync(full, atime, entry.name === "stale-note.md" ? STALE_MTIME : FRESH_MTIME);
      }
    }
  };
  walk(storeDir);
}

/** Fresh copy of the committed fixtures at the canonical mtimes. */
export function resetStore() {
  if (existsSync(STORE)) rmSync(STORE, { recursive: true });
  cpSync(FIXTURES, STORE, { recursive: true });
  normalizeMtimes(STORE);
  return STORE;
}
