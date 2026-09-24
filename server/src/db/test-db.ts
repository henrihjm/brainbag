import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import { createDb, type Db } from './index';

/**
 * Apply the checked-in `drizzle/` migrations to an existing database — the
 * same SQL that `npm run db:migrate` ships.
 */
export function migrateDb(db: Db): Db {
  migrate(db, {
    migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)),
  });
  return db;
}

/**
 * Bootstrap an isolated integration-test database: in-memory SQLite migrated
 * up from the checked-in `drizzle/` migrations — not a schema push — so tests
 * exercise exactly the SQL that ships.
 *
 * The auth and graph tasks reuse this verbatim as their test bootstrap.
 * Route-handler tests go through the `getDb()` singleton instead (pinned to
 * `:memory:` by the vitest config) and call `migrateDb(getDb())` themselves.
 */
export function createTestDb(): Db {
  return migrateDb(createDb(':memory:'));
}
