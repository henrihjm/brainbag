import { createHash, randomBytes } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { Db } from '../db/index';
import { sessions, users } from '../db/schema';

/**
 * Server-side web sessions — spec §2. The cookie carries a random 32-byte
 * secret; the `sessions` table stores only its SHA-256 hash, so a database
 * leak does not leak usable credentials. 30-day sliding-none expiry: the
 * lifetime is fixed at creation.
 */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function hashSessionSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export type CreatedSession = {
  /** Given to the client exactly once, as the cookie value. */
  secret: string;
  /** SHA-256 of the secret — the primary key actually stored. */
  id: string;
  userId: string;
  expiresAt: Date;
};

export type ResolvedSession = {
  session: typeof sessions.$inferSelect;
  user: typeof users.$inferSelect;
};

export function createSession(
  db: Db,
  userId: string,
  now: Date = new Date(),
): CreatedSession {
  const secret = randomBytes(32).toString('base64url');
  const id = hashSessionSecret(secret);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  db.insert(sessions).values({ id, userId, expiresAt }).run();
  return { secret, id, userId, expiresAt };
}

/**
 * Look up a session by its secret. Returns null for unknown, revoked, and
 * expired sessions — all fail closed. An expired row is reaped on the way
 * out so it cannot accumulate.
 */
export function resolveSession(
  db: Db,
  secret: string | undefined,
  now: Date = new Date(),
): ResolvedSession | null {
  if (!secret) return null;
  const row = db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, hashSessionSecret(secret)))
    .get();
  if (!row) return null;
  if (row.session.expiresAt.getTime() <= now.getTime()) {
    db.delete(sessions).where(eq(sessions.id, row.session.id)).run();
    return null;
  }
  return row;
}

/** Delete a session row (logout). Idempotent: true when a row was removed. */
export function deleteSession(db: Db, secret: string | undefined): boolean {
  if (!secret) return false;
  const result = db
    .delete(sessions)
    .where(eq(sessions.id, hashSessionSecret(secret)))
    .run();
  return result.changes > 0;
}
