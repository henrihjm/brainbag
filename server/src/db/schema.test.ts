// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { describe, expect, it } from 'vitest';

import {
  apiTokens,
  devices,
  entities,
  observations,
  oneTimeCodes,
  relations,
  sessions,
  syncFiles,
  users,
} from './schema';
import { createDb, type Db } from './index';
import { createTestDb } from './test-db';

// Whole-second timestamp: mode 'timestamp' stores seconds, so fractional
// values would not round-trip exactly.
const SEED_TIME = new Date('2024-09-25T18:00:00Z');

function insertUser(db: Db, id: string, email: string) {
  return db
    .insert(users)
    .values({
      id,
      email,
      passwordHash: 'argon2id$m=65536,t=3,p=4$test$hash',
      createdAt: SEED_TIME,
    })
    .returning()
    .get();
}

function insertEntity(db: Db, id: string, userId: string, name: string) {
  return db
    .insert(entities)
    .values({ id, userId, name, entityType: 'project', createdAt: SEED_TIME })
    .returning()
    .get();
}

describe('users', () => {
  it('round-trips a user, including the whole-second created_at', () => {
    const db = createTestDb();

    const row = insertUser(db, 'u-1', 'alice@example.com');

    expect(row.id).toBe('u-1');
    expect(row.email).toBe('alice@example.com');
    expect(row.passwordHash).toMatch(/^argon2id\$/);
    expect(row.createdAt.getTime()).toBe(SEED_TIME.getTime());
  });

  it('rejects a duplicate email', () => {
    const db = createTestDb();
    insertUser(db, 'u-1', 'alice@example.com');

    expect(() => insertUser(db, 'u-2', 'alice@example.com')).toThrowError(
      /UNIQUE constraint failed: users\.email/,
    );
  });
});

describe('sessions', () => {
  it('stores a session row for a real user', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    const [session] = db
      .insert(sessions)
      .values({
        id: 's-1',
        userId: alice.id,
        expiresAt: new Date('2024-10-01T00:00:00Z'),
      })
      .returning()
      .all();

    expect(session.id).toBe('s-1');
    expect(session.userId).toBe('u-1');
    expect(session.expiresAt.getTime()).toBe(
      new Date('2024-10-01T00:00:00Z').getTime(),
    );
  });

  it('rejects a session for a missing user (foreign key)', () => {
    const db = createTestDb();

    expect(() =>
      db
        .insert(sessions)
        .values({ id: 's-1', userId: 'no-such-user', expiresAt: SEED_TIME })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('api_tokens', () => {
  it('defaults last_used_at and revoked_at to null', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    const [token] = db
      .insert(apiTokens)
      .values({
        id: 't-1',
        userId: alice.id,
        name: 'Cursor laptop',
        tokenHash: 'a'.repeat(64),
      })
      .returning()
      .all();

    expect(token.name).toBe('Cursor laptop');
    expect(token.tokenHash).toHaveLength(64);
    expect(token.lastUsedAt).toBeNull();
    expect(token.revokedAt).toBeNull();
  });

  it('rejects a token for a missing user (foreign key)', () => {
    const db = createTestDb();

    expect(() =>
      db
        .insert(apiTokens)
        .values({
          id: 't-1',
          userId: 'no-such-user',
          name: 'x',
          tokenHash: 'a',
        })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('entities', () => {
  it('lets two different users each create an entity named "PT" — names are unique per user, not globally', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-alice', 'alice@example.com');
    const bob = insertUser(db, 'u-bob', 'bob@example.com');

    const a = insertEntity(db, 'e-a', alice.id, 'PT');
    const b = insertEntity(db, 'e-b', bob.id, 'PT');

    expect(a.name).toBe('PT');
    expect(b.name).toBe('PT');
    expect(a.userId).toBe('u-alice');
    expect(b.userId).toBe('u-bob');

    const rows = db.select().from(entities).all();
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.name)).toEqual(['PT', 'PT']);
  });

  it('rejects the same entity name twice for one user (unique on user_id + name)', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-alice', 'alice@example.com');
    insertEntity(db, 'e-1', alice.id, 'PT');

    expect(() => insertEntity(db, 'e-2', alice.id, 'PT')).toThrowError(
      /UNIQUE constraint failed: entities\.user_id, entities\.name/,
    );
  });

  it('rejects an entity for a missing user (foreign key)', () => {
    const db = createTestDb();

    expect(() =>
      db
        .insert(entities)
        .values({
          id: 'e-1',
          userId: 'no-such-user',
          name: 'PT',
          entityType: 'project',
          createdAt: SEED_TIME,
        })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('observations', () => {
  it('stores observation content on an entity', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');
    const entity = insertEntity(db, 'e-1', alice.id, 'PT');

    const [obs] = db
      .insert(observations)
      .values({
        id: 'o-1',
        userId: alice.id,
        entityId: entity.id,
        content: 'Hosted at pt.example.com',
      })
      .returning()
      .all();

    expect(obs.content).toBe('Hosted at pt.example.com');
    expect(obs.entityId).toBe('e-1');
    expect(obs.userId).toBe('u-1');
  });

  it('rejects an observation on a missing entity (foreign key)', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    expect(() =>
      db
        .insert(observations)
        .values({
          id: 'o-1',
          userId: alice.id,
          entityId: 'no-such-entity',
          content: 'x',
        })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('relations', () => {
  it('stores a directed relation between two entities', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');
    const henri = insertEntity(db, 'e-1', alice.id, 'Henri');
    const pt = insertEntity(db, 'e-2', alice.id, 'PT');

    const [rel] = db
      .insert(relations)
      .values({
        id: 'r-1',
        userId: alice.id,
        fromEntityId: henri.id,
        toEntityId: pt.id,
        relationType: 'works_on',
      })
      .returning()
      .all();

    expect(rel.fromEntityId).toBe('e-1');
    expect(rel.toEntityId).toBe('e-2');
    expect(rel.relationType).toBe('works_on');

    const rows = db.select().from(relations).all();
    expect(rows).toHaveLength(1);
  });

  it('rejects a relation with a missing endpoint (foreign key)', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');
    const henri = insertEntity(db, 'e-1', alice.id, 'Henri');

    expect(() =>
      db
        .insert(relations)
        .values({
          id: 'r-1',
          userId: alice.id,
          fromEntityId: henri.id,
          toEntityId: 'no-such-entity',
          relationType: 'works_on',
        })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('devices', () => {
  it('stores a device with null last_seen_at and revoked_at by default', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    const [device] = db
      .insert(devices)
      .values({
        id: 'd-1',
        userId: alice.id,
        name: 'studio Mac',
        tokenHash: 'a'.repeat(64),
        createdAt: SEED_TIME,
      })
      .returning()
      .all();

    expect(device.name).toBe('studio Mac');
    expect(device.tokenHash).toHaveLength(64);
    expect(device.lastSeenAt).toBeNull();
    expect(device.revokedAt).toBeNull();
  });

  it('rejects a device for a missing user (foreign key)', () => {
    const db = createTestDb();

    expect(() =>
      db
        .insert(devices)
        .values({
          id: 'd-1',
          userId: 'no-such-user',
          name: 'x',
          tokenHash: 'a'.repeat(64),
          createdAt: SEED_TIME,
        })
        .run(),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });

  it('rejects a duplicate token hash (unique)', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    const mint = (id: string) =>
      db
        .insert(devices)
        .values({
          id,
          userId: alice.id,
          name: id,
          tokenHash: 'a'.repeat(64),
          createdAt: SEED_TIME,
        })
        .run();

    mint('d-1');
    expect(() => mint('d-2')).toThrowError(
      /UNIQUE constraint failed: devices\.token_hash/,
    );
  });
});

describe('one_time_codes', () => {
  it('stores an issued code with null consumed_at', () => {
    const db = createTestDb();

    const [code] = db
      .insert(oneTimeCodes)
      .values({
        id: 'c-1',
        email: 'alice@example.com',
        codeHash: 'b'.repeat(64),
        requestIp: '203.0.113.7',
        createdAt: SEED_TIME,
        expiresAt: new Date('2024-09-25T18:15:00Z'),
      })
      .returning()
      .all();

    expect(code.email).toBe('alice@example.com');
    expect(code.requestIp).toBe('203.0.113.7');
    expect(code.consumedAt).toBeNull();
    expect(code.expiresAt.getTime()).toBe(
      new Date('2024-09-25T18:15:00Z').getTime(),
    );
  });

  it('rejects a duplicate code hash (unique)', () => {
    const db = createTestDb();

    const issue = (id: string) =>
      db
        .insert(oneTimeCodes)
        .values({
          id,
          email: 'alice@example.com',
          codeHash: 'b'.repeat(64),
          createdAt: SEED_TIME,
          expiresAt: new Date('2024-09-25T18:15:00Z'),
        })
        .run();

    issue('c-1');
    expect(() => issue('c-2')).toThrowError(
      /UNIQUE constraint failed: one_time_codes\.code_hash/,
    );
  });
});

describe('sync_files', () => {
  function insertFile(
    db: Db,
    id: string,
    userId: string,
    path: string,
    version: number,
    seq: number,
  ) {
    return db
      .insert(syncFiles)
      .values({
        id,
        userId,
        path,
        hash: 'c'.repeat(64),
        version,
        seq,
        modifiedAt: SEED_TIME,
      })
      .returning()
      .get();
  }

  it('defaults deleted to false and round-trips the path', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');

    const file = insertFile(db, 'f-1', alice.id, 'notes/icebergs.md', 1, 1);
    expect(file.deleted).toBe(false);
    expect(file.path).toBe('notes/icebergs.md');
    expect(file.hash).toHaveLength(64);
  });

  it('rejects the same (user, path, version) twice — versions are never reused', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');
    insertFile(db, 'f-1', alice.id, 'notes/icebergs.md', 1, 1);

    expect(() =>
      insertFile(db, 'f-2', alice.id, 'notes/icebergs.md', 1, 2),
    ).toThrowError(
      /UNIQUE constraint failed: sync_files\.user_id, sync_files\.path, sync_files\.version/,
    );
  });

  it('lets two users hold the same path at the same version (scope is per user)', () => {
    const db = createTestDb();
    const alice = insertUser(db, 'u-1', 'alice@example.com');
    const bob = insertUser(db, 'u-2', 'bob@example.com');

    const a = insertFile(db, 'f-1', alice.id, 'notes/shared.md', 1, 1);
    const b = insertFile(db, 'f-2', bob.id, 'notes/shared.md', 1, 1);

    expect(a.path).toBe('notes/shared.md');
    expect(b.path).toBe('notes/shared.md');
    expect(db.select().from(syncFiles).all()).toHaveLength(2);
  });

  it('rejects a file for a missing user (foreign key)', () => {
    const db = createTestDb();

    expect(() =>
      insertFile(db, 'f-1', 'no-such-user', 'notes/x.md', 1, 1),
    ).toThrowError(/FOREIGN KEY constraint failed/);
  });
});

describe('migrations on a fresh SQLite file', () => {
  it('applies every checked-in migration to a brand-new database file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'brainbag-db-'));
    const db = createDb(join(dir, 'fresh.db'));
    try {
      // Not a schema push: the exact SQL that ships, applied in order.
      migrate(db, {
        migrationsFolder: fileURLToPath(
          new URL('../../drizzle', import.meta.url),
        ),
      });

      // Every sync table is present and writable on the fresh file.
      const alice = insertUser(db, 'u-1', 'alice@example.com');
      db.insert(devices)
        .values({
          id: 'd-1',
          userId: alice.id,
          name: 'studio Mac',
          tokenHash: 'a'.repeat(64),
          createdAt: SEED_TIME,
        })
        .run();
      db.insert(oneTimeCodes)
        .values({
          id: 'c-1',
          email: 'alice@example.com',
          codeHash: 'b'.repeat(64),
          createdAt: SEED_TIME,
          expiresAt: SEED_TIME,
        })
        .run();
      db.insert(syncFiles)
        .values({
          id: 'f-1',
          userId: alice.id,
          path: 'notes/icebergs.md',
          hash: null,
          version: 1,
          seq: 1,
          deleted: true,
          modifiedAt: SEED_TIME,
        })
        .run();
    } finally {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
