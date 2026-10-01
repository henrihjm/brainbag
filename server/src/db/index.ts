// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Database from 'better-sqlite3';
import {
  drizzle,
  type BetterSQLite3Database,
} from 'drizzle-orm/better-sqlite3';

import * as schema from './schema';

// drizzle() returns the database intersected with `{ $client }` (the raw
// better-sqlite3 handle); keeping the intersection lets tests close the
// connection without casts.
export type Db = BetterSQLite3Database<typeof schema> & {
  $client: Database.Database;
};

/**
 * Create a Drizzle-wrapped SQLite connection.
 *
 * Pure factory: callers hand in the database location (file path or
 * `:memory:`), so tests can spin up isolated databases and the app can read
 * `DATABASE_URL` in exactly one place.
 *
 * Per-user isolation is enforced one layer up: every graph table carries
 * `user_id`, and every repository call takes an authenticated identity.
 */
export function createDb(url: string): Db {
  const sqlite = new Database(url);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  return drizzle(sqlite, { schema });
}
