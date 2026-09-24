import { and, eq, gt } from 'drizzle-orm';

import type { Db } from '../db';
import { sessions } from '../db/schema';
import { generateSessionToken, sha256Hex } from './tokens';

/**
 * Browser sessions — spec (art_bnlQPtx5).
 *
 * A session exists only inside the sign-in flow that mints device tokens;
 * the sync protocol itself never sees one (every sync call carries a
 * `bgs_` device token instead). The session id is the sha256 of the token:
 * the plaintext token travels in an HttpOnly cookie and is never stored.
 */

/** Sign-in exists to mint devices; 15 minutes is plenty. */
export const SESSION_TTL_MS = 15 * 60 * 1000;

export const SESSION_COOKIE = 'bgs_session';

export interface SessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
}

export const sessionRepo = {
  /**
   * Mint a browser session. The plaintext token is returned exactly once;
   * only its digest is stored, so a database read cannot yield a live cookie.
   */
  async create(
    db: Db,
    userId: string,
    opts: { ttlMs?: number; now?: Date } = {},
  ): Promise<{ session: SessionRecord; token: string }> {
    const token = generateSessionToken();
    const now = opts.now ?? new Date();
    const expiresAt = new Date(now.getTime() + (opts.ttlMs ?? SESSION_TTL_MS));
    const [row] = await db
      .insert(sessions)
      .values({ id: sha256Hex(token), userId, expiresAt })
      .returning();
    return {
      session: { id: row.id, userId: row.userId, expiresAt: row.expiresAt },
      token,
    };
  },

  /**
   * Resolve a live session token. Expired sessions resolve to null — the
   * caller cannot (and should not have to) distinguish them from unknown ones.
   */
  async findLive(
    db: Db,
    token: string,
    now: Date = new Date(),
  ): Promise<SessionRecord | null> {
    const [row] = await db
      .select()
      .from(sessions)
      .where(
        and(eq(sessions.id, sha256Hex(token)), gt(sessions.expiresAt, now)),
      );
    if (!row) return null;
    return { id: row.id, userId: row.userId, expiresAt: row.expiresAt };
  },
} as const;

/**
 * Set-Cookie header for a minted session. `Secure` is unconditional: browsers
 * treat localhost as trustworthy, and every real deployment terminates TLS
 * (spec locked decision: TLS for v1).
 */
export function sessionCookieHeader(
  token: string,
  expiresAt: Date,
  now: Date = new Date(),
): string {
  const maxAge = Math.max(
    0,
    Math.floor((expiresAt.getTime() - now.getTime()) / 1000),
  );
  return [
    `${SESSION_COOKIE}=${token}`,
    `Max-Age=${maxAge}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
  ].join('; ');
}
