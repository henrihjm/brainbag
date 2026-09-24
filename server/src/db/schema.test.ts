import { describe, expect, it } from 'vitest';

import {
  apiTokens,
  entities,
  observations,
  relations,
  sessions,
  users,
} from './schema';
import type { Db } from './index';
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
