import { eq } from 'drizzle-orm';

import type { Db } from '../db/index';
import { users } from '../db/schema';
import { normalizeEmail } from './email';
import { hashPassword, verifyPassword } from './password';
import { createSession, type CreatedSession } from './sessions';

/**
 * Login — spec §2: email + password against the `users` table; success mints
 * a server-side session (the route layer turns it into a cookie). Wrong
 * password and unknown email are the same error, and the timing of both is
 * equalized so login cannot be used to enumerate registered emails.
 */
export type LoginError = 'invalid_credentials';

export type LoginResult =
  | { ok: true; user: typeof users.$inferSelect; session: CreatedSession }
  | { ok: false; error: LoginError };

// A throwaway argon2id hash: verified whenever the email is unknown, so the
// failed-login path costs one hash either way.
let dummyHashPromise: Promise<string> | undefined;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('timing-equalization-dummy');
  return dummyHashPromise;
}

export async function loginUser(
  db: Db,
  input: { email: string; password: string },
  now: Date = new Date(),
): Promise<LoginResult> {
  const email = normalizeEmail(input.email);
  const user = db.select().from(users).where(eq(users.email, email)).get();

  const storedHash = user?.passwordHash ?? (await dummyHash());
  const passwordOk = await verifyPassword(storedHash, input.password);

  if (!user || !passwordOk) return { ok: false, error: 'invalid_credentials' };
  return { ok: true, user, session: createSession(db, user.id, now) };
}
