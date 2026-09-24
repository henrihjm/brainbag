import { createDb, type Db } from './index';

let db: Db | undefined;

/**
 * App-side database singleton: lazily creates one connection from
 * `DATABASE_URL` (default `./data/pt.db`, matching drizzle.config.ts). Route
 * handlers and server code use this; tests construct their own isolated
 * `Db` via `createTestDb()` instead — with the vitest `DATABASE_URL`
 * override, route-handler tests get an in-memory singleton for free.
 */
export function getDb(): Db {
  db ??= createDb(process.env.DATABASE_URL ?? './data/pt.db');
  return db;
}
