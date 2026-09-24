import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { createDb, type Db } from './index';

/**
 * Process-wide database handle for the route handlers.
 *
 * `createDb` stays a pure factory — tests never import this module, they
 * hand `createTestDb()` output to the handlers directly. Routes resolve their
 * location from `DATABASE_URL` in exactly one place, and a file-backed path
 * gets its parent directory created on first use.
 */

let cached: Db | null = null;

export function getDb(): Db {
  if (!cached) {
    const url = process.env.DATABASE_URL ?? './data/brainbag.db';
    if (url !== ':memory:') {
      mkdirSync(dirname(url), { recursive: true });
    }
    cached = createDb(url);
  }
  return cached;
}
