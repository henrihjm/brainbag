// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { createDb, type Db } from './index';

/**
 * Bootstrap an isolated integration-test database: in-memory SQLite migrated
 * up from the checked-in `drizzle/` migrations — not a schema push — so tests
 * exercise exactly the SQL that ships.
 *
 * The auth and graph tasks reuse this verbatim as their test bootstrap.
 */
export function createTestDb(): Db {
  const db = createDb(':memory:');
  migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
  });
  return db;
}
