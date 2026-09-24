import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { Db } from '../db';
import { users } from '../db/schema';
import { codeRepo } from '../sync/codes';
import { jsonResponse, readJsonBody } from './http';
import type { Mailer } from './mailer';
import { sessionCookieHeader, sessionRepo } from './sessions';
import { generateOneTimeCode, sha256Hex } from './tokens';

/**
 * Auth route handlers — spec (art_bnlQPtx5).
 *
 * Magic-link sign-in: `POST /api/auth/magic-link` issues a single-use code
 * (15-minute expiry, rate-limited per email and per IP); `POST /api/auth/verify`
 * exchanges the code — in the POST body, never a query string — for a browser
 * session that exists only to mint device tokens.
 *
 * Handlers are framework-agnostic factories over injected dependencies, so the
 * vitest suite runs them against an isolated `createTestDb()` database and a
 * fake clock; the route files under src/app/api wire the real ones.
 */

/** Route policy: single-use codes expire in 15 minutes (spec, art_bnlQPtx5). */
export const CODE_TTL_MS = 15 * 60 * 1000;

/** Rate-limit policy: codes issued per email and per IP within the window. */
export const PER_EMAIL_LIMIT = 3;
export const PER_IP_LIMIT = 10;
export const RATE_WINDOW_MS = 15 * 60 * 1000;

export interface AuthHandlersDeps {
  db: Db;
  mailer: Mailer;
  /** Injectable clock for tests; routes use the real one. */
  now?(): Date;
}

/** Email shape check after trimming and lowercasing — enough for a sign-in form. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createAuthHandlers(deps: AuthHandlersDeps) {
  const { db, mailer } = deps;
  const now = deps.now ?? (() => new Date());

  /** First hop of a proxy chain; null when no proxy headers are present. */
  function clientIp(req: Request): string | null {
    const forwarded = req.headers.get('x-forwarded-for');
    const first = forwarded?.split(',')[0]?.trim();
    if (first) return first;
    return req.headers.get('x-real-ip');
  }

  async function magicLink(req: Request): Promise<Response> {
    const body = await readJsonBody(req);
    const rawEmail = body?.email;
    const email =
      typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!email || !EMAIL_PATTERN.test(email)) {
      return jsonResponse(400, { error: 'invalid_email' });
    }

    const ip = clientIp(req);
    const windowStart = new Date(now().getTime() - RATE_WINDOW_MS);
    const byEmail = await codeRepo.countRecentByEmail(db, email, windowStart);
    const byIp = ip ? await codeRepo.countRecentByIp(db, ip, windowStart) : 0;
    if (byEmail >= PER_EMAIL_LIMIT) {
      return jsonResponse(
        429,
        { error: 'rate_limited_email' },
        { 'retry-after': String(Math.ceil(RATE_WINDOW_MS / 1000)) },
      );
    }
    if (ip && byIp >= PER_IP_LIMIT) {
      return jsonResponse(
        429,
        { error: 'rate_limited_ip' },
        { 'retry-after': String(Math.ceil(RATE_WINDOW_MS / 1000)) },
      );
    }

    const code = generateOneTimeCode();
    await codeRepo.issue(db, {
      email,
      codeHash: sha256Hex(code),
      requestIp: ip ?? undefined,
      expiresAt: new Date(now().getTime() + CODE_TTL_MS),
    });
    await mailer.send(email, code);
    // The response never says whether the account exists — issue is not a
    // membership oracle.
    return jsonResponse(200, { ok: true });
  }

  async function findOrCreateUser(email: string) {
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.email, email));
    if (existing) return existing;
    try {
      // Magic-link only: no password ever exists. The column is NOT NULL, so
      // first sign-in stores a sentinel that no login path will ever check.
      const [created] = await db
        .insert(users)
        .values({
          id: randomUUID(),
          email,
          passwordHash: '!magic-link',
          createdAt: now(),
        })
        .returning();
      return created;
    } catch (err) {
      // Concurrent first sign-ins race the unique email index: the loser
      // re-reads the winner's row. Anything else rethrows.
      const [raced] = await db
        .select()
        .from(users)
        .where(eq(users.email, email));
      if (!raced) throw err;
      return raced;
    }
  }

  async function verify(req: Request): Promise<Response> {
    const body = await readJsonBody(req);
    const rawEmail = body?.email;
    const email =
      typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const rawCode = body?.code;
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!email || !EMAIL_PATTERN.test(email) || !code) {
      return jsonResponse(400, { error: 'invalid_request' });
    }

    const consumed = await codeRepo.consume(db, sha256Hex(code), now());
    if (!consumed || consumed.email !== email) {
      // Unknown, expired, already used, or bound to a different address —
      // indistinguishable by design. A mismatched email burns the code:
      // fail-closed, and the rate limit caps the burn-down attack.
      return jsonResponse(401, { error: 'invalid_code' });
    }

    const user = await findOrCreateUser(email);
    const { session, token } = await sessionRepo.create(db, user.id, {
      now: now(),
    });
    const res = jsonResponse(200, { user: { id: user.id, email: user.email } });
    res.headers.append(
      'set-cookie',
      sessionCookieHeader(token, session.expiresAt, now()),
    );
    return res;
  }

  return { magicLink, verify } as const;
}
