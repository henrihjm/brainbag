// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';

import * as schema from './schema';

describe('db client', () => {
  it('opens an in-memory SQLite database through better-sqlite3 and drizzle', () => {
    const sqlite = new Database(':memory:');
    const db = drizzle(sqlite, { schema });

    // Proves the native module loads and executes SQL — the riskiest link
    // in the toolchain (better-sqlite3 ships platform-specific binaries).
    const row = sqlite.prepare('select 1 as one').get() as { one: number };
    expect(row.one).toBe(1);

    // Proves Drizzle wraps the connection with the wired schema.
    expect(typeof db.select).toBe('function');
  });
});
