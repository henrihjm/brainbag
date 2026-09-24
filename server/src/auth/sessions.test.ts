import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { Db } from '../db/index';
import { sessions } from '../db/schema';
import { createTestDb } from '../db/test-db';
import { registerUser } from './register';
import {
  SESSION_TTL_MS,
  createSession,
  deleteSession,
  resolveSession,
} from './sessions';

const NOW = new Date('2026-09-24T12:00:00Z');

async function seedUser(db: Db, email: string) {
  const result = await registerUser(db, {
    email,
    password: 'long-enough-pass',
  });
  if (!result.ok) throw new Error(`seed failed: ${result.error}`);
  return result.user;
}

describe('createSession', () => {
  it('stores the sha256 hash of the secret, never the secret itself', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');

    const created = createSession(db, user.id, NOW);

    expect(created.id).toBe(
      createHash('sha256').update(created.secret).digest('hex'),
    );
    expect(created.userId).toBe(user.id);
    expect(created.expiresAt.getTime()).toBe(NOW.getTime() + SESSION_TTL_MS);

    const [row] = db.select().from(sessions).all();
    expect(row.id).toBe(created.id);
    expect(row.userId).toBe(user.id);
  });

  it('gives two sessions of one user distinct secrets and ids', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');

    const a = createSession(db, user.id, NOW);
    const b = createSession(db, user.id, NOW);

    expect(a.secret).not.toBe(b.secret);
    expect(a.id).not.toBe(b.id);
  });
});

describe('resolveSession', () => {
  it('round-trips the secret to the session and its user', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');
    const created = createSession(db, user.id, NOW);

    const resolved = resolveSession(db, created.secret, NOW);

    expect(resolved).not.toBeNull();
    expect(resolved?.session.id).toBe(created.id);
    expect(resolved?.user.email).toBe('alice@example.com');
  });

  it('returns null for an unknown secret', () => {
    const db = createTestDb();
    expect(resolveSession(db, 'no-such-secret')).toBeNull();
  });

  it('returns null without a secret', () => {
    const db = createTestDb();
    expect(resolveSession(db, undefined)).toBeNull();
  });

  it('fails closed on an expired session and reaps the row', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');
    const created = createSession(
      db,
      user.id,
      new Date(NOW.getTime() - SESSION_TTL_MS - 1),
    );

    const resolved = resolveSession(db, created.secret, NOW);

    expect(resolved).toBeNull();
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it('treats a session expiring exactly now as expired', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');
    const created = createSession(db, user.id, NOW);

    expect(resolveSession(db, created.secret, created.expiresAt)).toBeNull();
  });
});

describe('deleteSession', () => {
  it('deletes the row and invalidates the secret', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');
    const created = createSession(db, user.id, NOW);

    expect(deleteSession(db, created.secret)).toBe(true);
    expect(resolveSession(db, created.secret, NOW)).toBeNull();
  });

  it('is idempotent', async () => {
    const db = createTestDb();
    const user = await seedUser(db, 'alice@example.com');
    const created = createSession(db, user.id, NOW);

    expect(deleteSession(db, created.secret)).toBe(true);
    expect(deleteSession(db, created.secret)).toBe(false);
  });
});
