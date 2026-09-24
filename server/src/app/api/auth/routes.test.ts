import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { SESSION_COOKIE_NAME, readSessionCookie } from '../../../auth/cookies';
import { createSession, resolveSession } from '../../../auth/sessions';
import { users } from '../../../db/schema';
import { getDb } from '../../../db/single';
import { POST as loginPOST } from './login/route';
import { POST as logoutPOST } from './logout/route';
import { POST as registerPOST } from './register/route';
import { migrateDb } from '../../../db/test-db';

// The singleton Db starts empty (the app applies migrations out-of-band with
// `npm run db:migrate`); bootstrap this test's in-memory database up front.
migrateDb(getDb());

/**
 * Integration tests over the actual route handlers — the HTTP surface of the
 * web auth flows. The singleton Db is pointed at an in-memory database by
 * the vitest `DATABASE_URL` override, so these run real SQL with no server
 * process and never touch `./data/pt.db`.
 *
 * Covers spec criterion 1 (two people register and log in, each their own
 * session) and the credential-hygiene parts of criterion 6.
 */
const BASE = 'https://pt.example.com/api/auth';

function postJSON(
  handler: (request: Request) => Promise<Response>,
  body?: unknown,
  cookie?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cookie) headers.Cookie = cookie;
  return handler(
    new Request(`${BASE}/request`, {
      method: 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

describe('POST /api/auth/register', () => {
  it('creates an account and returns the user without a session cookie', async () => {
    const response = await postJSON(registerPOST, {
      email: 'a@example.com',
      password: 'password-a1',
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as { user: { email: string } };
    expect(body.user.email).toBe('a@example.com');
    // Registration and login are separate steps — no session yet.
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects a duplicate email with 409', async () => {
    await postJSON(registerPOST, {
      email: 'dup@example.com',
      password: 'password-d1',
    });
    const response = await postJSON(registerPOST, {
      email: 'DUP@example.com',
      password: 'password-d2',
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'duplicate_email' });
  });

  it('rejects a malformed body with 400', async () => {
    const response = await registerPOST(
      new Request(`${BASE}/register`, {
        method: 'POST',
        body: 'not-json{',
      }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_body' });
  });
});

describe('POST /api/auth/login', () => {
  it('logs both people in — distinct session rows, each resolving to its own user', async () => {
    await postJSON(registerPOST, {
      email: 'login-a@example.com',
      password: 'password-a1',
    });
    await postJSON(registerPOST, {
      email: 'login-b@example.com',
      password: 'password-b1',
    });

    const loginA = await postJSON(loginPOST, {
      email: 'login-a@example.com',
      password: 'password-a1',
    });
    const loginB = await postJSON(loginPOST, {
      email: 'login-b@example.com',
      password: 'password-b1',
    });

    expect(loginA.status).toBe(200);
    expect(loginB.status).toBe(200);

    const secretA = readSessionCookie(loginA.headers.get('set-cookie'));
    const secretB = readSessionCookie(loginB.headers.get('set-cookie'));
    expect(secretA).toBeTruthy();
    expect(secretB).toBeTruthy();
    expect(secretA).not.toBe(secretB);

    const resolvedA = resolveSession(getDb(), secretA);
    const resolvedB = resolveSession(getDb(), secretB);
    expect(resolvedA?.user.email).toBe('login-a@example.com');
    expect(resolvedB?.user.email).toBe('login-b@example.com');
    expect(resolvedA?.session.id).not.toBe(resolvedB?.session.id);
  });

  it('sets the required cookie flags', async () => {
    await postJSON(registerPOST, {
      email: 'flags@example.com',
      password: 'password-f1',
    });
    const response = await postJSON(loginPOST, {
      email: 'flags@example.com',
      password: 'password-f1',
    });

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
  });

  it('rejects a wrong password with 401 and no cookie', async () => {
    await postJSON(registerPOST, {
      email: 'wrongpw@example.com',
      password: 'password-w1',
    });
    const response = await postJSON(loginPOST, {
      email: 'wrongpw@example.com',
      password: 'totally-wrong',
    });

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'invalid_credentials' });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects an unknown email with 401', async () => {
    const response = await postJSON(loginPOST, {
      email: 'nobody@example.com',
      password: 'password-n1',
    });

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});

describe('POST /api/auth/logout', () => {
  it('deletes the session row and invalidates the cookie', async () => {
    await postJSON(registerPOST, {
      email: 'logout@example.com',
      password: 'password-l1',
    });
    const login = await postJSON(loginPOST, {
      email: 'logout@example.com',
      password: 'password-l1',
    });
    const secret = readSessionCookie(login.headers.get('set-cookie'));
    expect(resolveSession(getDb(), secret)).not.toBeNull();

    const logout = await postJSON(
      logoutPOST,
      undefined,
      `${SESSION_COOKIE_NAME}=${secret}`,
    );

    expect(logout.status).toBe(204);
    expect(logout.headers.get('set-cookie') ?? '').toContain('Max-Age=0');
    // The row is gone — the old cookie no longer resolves.
    expect(resolveSession(getDb(), secret)).toBeNull();
  });

  it('stays 204 without a session cookie', async () => {
    const response = await postJSON(logoutPOST, undefined);
    expect(response.status).toBe(204);
  });
});

describe('expired sessions', () => {
  it('fail closed — an expired secret resolves to nothing', async () => {
    await postJSON(registerPOST, {
      email: 'expired@example.com',
      password: 'password-e1',
    });
    const db = getDb();
    const user = db
      .select()
      .from(users)
      .where(eq(users.email, 'expired@example.com'))
      .get();
    if (!user) throw new Error('expected the seeded user to exist');

    // Created 30 days ago → already expired; resolveSession reaps the row.
    const created = createSession(
      db,
      user.id,
      new Date(Date.now() - 31 * 24 * 60 * 60 * 1000),
    );

    expect(resolveSession(db, created.secret)).toBeNull();
  });
});
