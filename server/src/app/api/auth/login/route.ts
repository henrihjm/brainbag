import { buildSessionCookie } from '../../../../auth/cookies';
import { jsonResponse, readCredentials } from '../../../../auth/http';
import { loginUser } from '../../../../auth/login';
import { getDb } from '../../../../db/single';

/**
 * POST /api/auth/login — verify credentials, mint a server-side session, and
 * set the session cookie (HttpOnly, Secure, SameSite=Lax — the flags live in
 * buildSessionCookie). Unknown email and wrong password are the same 401.
 */
export async function POST(request: Request): Promise<Response> {
  const credentials = await readCredentials(request);
  if (!credentials) return jsonResponse({ error: 'invalid_body' }, 400);

  const result = await loginUser(getDb(), credentials);
  if (!result.ok) {
    return jsonResponse({ error: 'invalid_credentials' }, 401);
  }

  const { user, session } = result;
  return jsonResponse({ user: { id: user.id, email: user.email } }, 200, {
    'Set-Cookie': buildSessionCookie(session.secret, session.expiresAt),
  });
}
