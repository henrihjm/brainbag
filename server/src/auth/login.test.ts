import { describe, expect, it } from 'vitest';

import type { Db } from '../db/index';
import { sessions } from '../db/schema';
import { createTestDb } from '../db/test-db';
import { SESSION_TTL_MS } from './sessions';
import { loginUser } from './login';
import { registerUser } from './register';

const PASSWORD = 'long-enough-pass';
const NOW = new Date('2026-09-24T12:00:00Z');

async function seedRegisteredUser(db: Db, email: string) {
  const result = await registerUser(db, { email, password: PASSWORD });
  if (!result.ok) throw new Error(`seed failed: ${result.error}`);
}

describe('loginUser', () => {
  it('logs in with the registered password and mints a session row', async () => {
    const db = createTestDb();
    await seedRegisteredUser(db, 'alice@example.com');

    const result = await loginUser(
      db,
      { email: 'alice@example.com', password: PASSWORD },
      NOW,
    );

    if (!result.ok) throw new Error('expected login to succeed');
    expect(result.user.email).toBe('alice@example.com');
    expect(result.session.userId).toBe(result.user.id);
    expect(result.session.expiresAt.getTime()).toBe(
      NOW.getTime() + SESSION_TTL_MS,
    );
    expect(db.select().from(sessions).all()).toHaveLength(1);
  });

  it('logs in with a different-cased email', async () => {
    const db = createTestDb();
    await seedRegisteredUser(db, 'alice@example.com');

    const result = await loginUser(
      db,
      { email: 'ALICE@EXAMPLE.COM', password: PASSWORD },
      NOW,
    );

    expect(result.ok).toBe(true);
  });

  it('gives two logins two distinct, simultaneously valid sessions', async () => {
    const db = createTestDb();
    await seedRegisteredUser(db, 'alice@example.com');

    const first = await loginUser(
      db,
      { email: 'alice@example.com', password: PASSWORD },
      NOW,
    );
    const second = await loginUser(
      db,
      { email: 'alice@example.com', password: PASSWORD },
      NOW,
    );

    if (!first.ok || !second.ok) {
      throw new Error('expected both logins to succeed');
    }
    expect(first.session.id).not.toBe(second.session.id);
    expect(db.select().from(sessions).all()).toHaveLength(2);
  });

  it('rejects a wrong password', async () => {
    const db = createTestDb();
    await seedRegisteredUser(db, 'alice@example.com');

    const result = await loginUser(
      db,
      { email: 'alice@example.com', password: 'a-wrong-password' },
      NOW,
    );

    expect(result).toEqual({ ok: false, error: 'invalid_credentials' });
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it('rejects an unknown email with the same error as a wrong password', async () => {
    const db = createTestDb();
    await seedRegisteredUser(db, 'alice@example.com');

    const result = await loginUser(
      db,
      { email: 'nobody@example.com', password: 'a-wrong-password' },
      NOW,
    );

    expect(result).toEqual({ ok: false, error: 'invalid_credentials' });
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });
});
