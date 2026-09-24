import { describe, expect, it } from 'vitest';

import { users } from '../db/schema';
import { createTestDb } from '../db/test-db';
import { registerUser } from './register';

const PASSWORD = 'long-enough-pass';

describe('registerUser', () => {
  it('creates a user with a lowercased email and an argon2id hash', async () => {
    const db = createTestDb();

    const result = await registerUser(db, {
      email: '  Alice@Example.COM ',
      password: PASSWORD,
    });

    if (!result.ok) throw new Error('expected registration to succeed');
    expect(result.user.email).toBe('alice@example.com');
    expect(result.user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(result.user.id).toMatch(
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
    );
  });

  it('rejects a duplicate email case-insensitively', async () => {
    const db = createTestDb();

    const first = await registerUser(db, {
      email: 'alice@example.com',
      password: PASSWORD,
    });
    expect(first.ok).toBe(true);

    const second = await registerUser(db, {
      email: 'ALICE@EXAMPLE.COM',
      password: PASSWORD,
    });
    expect(second).toEqual({ ok: false, error: 'duplicate_email' });
  });

  it('rejects a short password without writing a row', async () => {
    const db = createTestDb();

    const result = await registerUser(db, {
      email: 'alice@example.com',
      password: 'short',
    });

    expect(result).toEqual({ ok: false, error: 'weak_password' });
    expect(db.select().from(users).all()).toHaveLength(0);
  });

  it('rejects a malformed email without writing a row', async () => {
    const db = createTestDb();

    const result = await registerUser(db, {
      email: 'not-an-email',
      password: PASSWORD,
    });

    expect(result).toEqual({ ok: false, error: 'invalid_email' });
    expect(db.select().from(users).all()).toHaveLength(0);
  });

  it('lets two different people register — A and B each get their own account', async () => {
    const db = createTestDb();

    const a = await registerUser(db, {
      email: 'a@example.com',
      password: PASSWORD,
    });
    const b = await registerUser(db, {
      email: 'b@example.com',
      password: PASSWORD,
    });

    if (!a.ok || !b.ok)
      throw new Error('expected both registrations to succeed');
    expect(a.user.id).not.toBe(b.user.id);
  });
});
