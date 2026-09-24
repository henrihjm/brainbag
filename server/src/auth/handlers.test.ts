import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { oneTimeCodes, users } from '../db/schema';
import type { Db } from '../db';
import { createTestDb } from '../db/test-db';
import { createAuthHandlers } from './handlers';
import { logMailer, readSmtpConfig } from './mailer';
import type { Mailer } from './mailer';
import { sessionRepo } from './sessions';
import { sha256Hex } from './tokens';

/**
 * Magic-link flow — spec acceptance (art_bnlQPtx5): issue → verify → session;
 * single-use 15-minute codes; rate limits per email and per IP; the code in
 * the POST body, never a query string. The mailer is a spy, so no test sends
 * email; the log fallback has its own suite in mailer.test.ts.
 */

const BASE = 'https://sync.brainbag.test';

function jsonRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('auth handlers', () => {
  let db: Db;
  let clock: Date;
  let sent: { email: string; code: string }[];
  let mailer: Mailer;
  let handlers: ReturnType<typeof createAuthHandlers>;

  beforeEach(() => {
    db = createTestDb();
    // The clock only ever moves forward from real time: codeRepo.issue
    // stamps createdAt with the real clock, so a fake time in the past
    // would corrupt the rate-limit windows.
    clock = new Date();
    sent = [];
    mailer = {
      transport: 'log',
      async send(email, code) {
        sent.push({ email, code });
      },
    };
    handlers = createAuthHandlers({ db, mailer, now: () => clock });
  });

  async function issueCode(email: string, ip?: string): Promise<void> {
    const headers: Record<string, string> = ip ? { 'x-forwarded-for': ip } : {};
    const res = await handlers.magicLink(
      jsonRequest('/api/auth/magic-link', { email }, headers),
    );
    expect(res.status).toBe(200);
  }

  /** Issue and verify in one step; returns the session token from the cookie. */
  async function signIn(email: string, ip?: string): Promise<string> {
    await issueCode(email, ip);
    const code = sent.at(-1)!.code;
    const res = await handlers.verify(
      jsonRequest('/api/auth/verify', { email, code }),
    );
    expect(res.status).toBe(200);
    const cookie = res.headers
      .getSetCookie()
      .find((c) => c.startsWith('bgs_session='));
    expect(cookie).toBeDefined();
    return cookie!.split(';')[0].split('=').slice(1).join('=');
  }

  describe('magic-link', () => {
    it('issues a code that is stored only as a hash and handed to the mailer', async () => {
      await issueCode('alice@example.com');

      expect(sent).toHaveLength(1);
      expect(sent[0]!.email).toBe('alice@example.com');
      expect(sent[0]!.code).toMatch(/^\d{6}$/);

      const [row] = await db
        .select()
        .from(oneTimeCodes)
        .orderBy(asc(oneTimeCodes.createdAt));
      expect(row!.codeHash).toBe(sha256Hex(sent[0]!.code));
      expect(row!.codeHash).not.toContain(sent[0]!.code);
    });

    it('rejects a malformed email with 400 and issues nothing', async () => {
      const res = await handlers.magicLink(
        jsonRequest('/api/auth/magic-link', { email: 'not-an-email' }),
      );
      expect(res.status).toBe(400);
      expect(sent).toHaveLength(0);
      const rows = await db.select().from(oneTimeCodes);
      expect(rows).toHaveLength(0);
    });

    it('rejects a malformed body with 400', async () => {
      const notJson = new Request(`${BASE}/api/auth/magic-link`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'oops',
      });
      expect((await handlers.magicLink(notJson)).status).toBe(400);

      const notAnObject = new Request(`${BASE}/api/auth/magic-link`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '42',
      });
      expect((await handlers.magicLink(notAnObject)).status).toBe(400);
    });

    it('rate-limits per email: three codes per 15 minutes, then 429', async () => {
      for (let i = 0; i < 3; i += 1) await issueCode('alice@example.com');
      expect(sent).toHaveLength(3);

      const res = await handlers.magicLink(
        jsonRequest('/api/auth/magic-link', { email: 'alice@example.com' }),
      );
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('900');
      expect(sent).toHaveLength(3);
    });

    it('rate-limits per IP: ten codes across emails, then 429', async () => {
      for (let i = 0; i < 10; i += 1) {
        await issueCode(`user-${i}@example.com`, '203.0.113.7');
      }
      const res = await handlers.magicLink(
        jsonRequest(
          '/api/auth/magic-link',
          { email: 'user-10@example.com' },
          { 'x-forwarded-for': '203.0.113.7' },
        ),
      );
      expect(res.status).toBe(429);
      expect(JSON.parse(await res.text()).error).toBe('rate_limited_ip');
      expect(sent).toHaveLength(10);
    });

    it('the rate-limit window rolls over after 15 minutes', async () => {
      for (let i = 0; i < 3; i += 1) await issueCode('alice@example.com');
      clock = new Date(clock.getTime() + 16 * 60 * 1000);
      await issueCode('alice@example.com');
      expect(sent).toHaveLength(4);
    });
  });

  describe('verify', () => {
    it('the full flow: issue → verify → a session that resolves live', async () => {
      const token = await signIn('alice@example.com');
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, 'alice@example.com'));
      const session = await sessionRepo.findLive(db, token);
      // A live session bound to the created account is the whole point:
      // the next step mints a device with it.
      expect(session).not.toBeNull();
      expect(session!.userId).toBe(user!.id);
    });

    it('exchanges the code for an HttpOnly session cookie and creates the account', async () => {
      await issueCode('Alice@Example.com'); // case is normalized at issue
      const code = sent[0]!.code;

      const res = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'alice@example.com', code }),
      );
      expect(res.status).toBe(200);

      const cookie = res.headers.getSetCookie()[0]!;
      expect(cookie).toContain('bgs_session=');
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('Secure');
      expect(cookie).toContain('SameSite=Lax');
      // Max-Age tracks the session's remaining life; SQLite timestamp columns
      // keep whole seconds, so allow the truncation.
      const maxAge = Number(cookie!.match(/Max-Age=(\d+)/)![1]);
      expect(maxAge).toBeGreaterThanOrEqual(15 * 60 - 1);
      expect(maxAge).toBeLessThanOrEqual(15 * 60);

      const body = (await res.json()) as { user: { email: string } };
      expect(body.user.email).toBe('alice@example.com');
    });

    it('is single-use: the same code verifies exactly once', async () => {
      await issueCode('alice@example.com');
      const code = sent[0]!.code;
      const first = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'alice@example.com', code }),
      );
      const second = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'alice@example.com', code }),
      );
      expect(first.status).toBe(200);
      expect(second.status).toBe(401);
    });

    it('rejects a wrong code with 401, indistinguishable from unknown', async () => {
      await issueCode('alice@example.com');
      const code = sent[0]!.code;
      const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
      const res = await handlers.verify(
        jsonRequest('/api/auth/verify', {
          email: 'alice@example.com',
          code: wrong,
        }),
      );
      expect(res.status).toBe(401);
    });

    it('rejects an expired code with 401', async () => {
      await issueCode('alice@example.com');
      const code = sent[0]!.code;
      clock = new Date(clock.getTime() + 16 * 60 * 1000);
      const res = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'alice@example.com', code }),
      );
      expect(res.status).toBe(401);
    });

    it('rejects a code presented for a different email — and burns it', async () => {
      await issueCode('alice@example.com');
      const code = sent[0]!.code;

      const hijack = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'bob@example.com', code }),
      );
      expect(hijack.status).toBe(401);

      // Fail-closed: the code no longer works for its own address either.
      const rightful = await handlers.verify(
        jsonRequest('/api/auth/verify', { email: 'alice@example.com', code }),
      );
      expect(rightful.status).toBe(401);
    });

    it('requires the code in the body, never a query string', async () => {
      await issueCode('alice@example.com');
      const code = sent[0]!.code;
      const res = await handlers.verify(
        new Request(`${BASE}/api/auth/verify?code=${code}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'alice@example.com' }),
        }),
      );
      expect(res.status).toBe(400);
    });
  });
});

describe('mailer', () => {
  it('logMailer prints the code to the server log', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const logger = logMailer();
      await logger.send('alice@example.com', '123456');
      expect(logger.transport).toBe('log');
      const line = spy.mock.calls.map(String).join('\n');
      expect(line).toContain('alice@example.com');
      expect(line).toContain('123456');
    } finally {
      spy.mockRestore();
    }
  });

  it('readSmtpConfig: unset host or from means the log fallback; a bad port throws', () => {
    expect(readSmtpConfig({})).toBeNull();
    expect(readSmtpConfig({ SMTP_HOST: 'smtp.example.com' })).toBeNull();
    expect(
      readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_FROM: 'no-reply@example.com',
      }),
    ).toMatchObject({ host: 'smtp.example.com', port: 587 });
    expect(() =>
      readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_FROM: 'no-reply@example.com',
        SMTP_PORT: 'smtp',
      }),
    ).toThrow(/SMTP_PORT/);
  });
});
