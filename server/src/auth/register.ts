import { randomUUID } from 'node:crypto';

import type { Db } from '../db/index';
import { users } from '../db/schema';
import { isValidEmail, normalizeEmail } from './email';
import { hashPassword, validatePassword } from './password';

/**
 * Registration — spec §2: email + password (argon2id), open in v1 (no invite
 * codes). Returns a typed error union instead of throwing for expected
 * failure states, so callers (route handlers, server actions) can map them
 * to responses without try/catching control flow.
 */
export type RegisteredUser = typeof users.$inferSelect;

export type RegisterError =
  'invalid_email' | 'weak_password' | 'duplicate_email';

export type RegisterResult =
  { ok: true; user: RegisteredUser } | { ok: false; error: RegisterError };

export async function registerUser(
  db: Db,
  input: { email: string; password: string },
  now: Date = new Date(),
): Promise<RegisterResult> {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) return { ok: false, error: 'invalid_email' };
  if (!validatePassword(input.password)) {
    return { ok: false, error: 'weak_password' };
  }

  const passwordHash = await hashPassword(input.password);
  try {
    const user = db
      .insert(users)
      .values({ id: randomUUID(), email, passwordHash, createdAt: now })
      .returning()
      .get();
    return { ok: true, user };
  } catch (err) {
    // Duplicate email is an expected state, not an error to swallow; anything
    // else propagates.
    if (isUniqueEmailViolation(err)) {
      return { ok: false, error: 'duplicate_email' };
    }
    throw err;
  }
}

function isUniqueEmailViolation(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  if (code === 'SQLITE_CONSTRAINT_UNIQUE') return true;
  return (
    err instanceof Error &&
    err.message === 'UNIQUE constraint failed: users.email'
  );
}
