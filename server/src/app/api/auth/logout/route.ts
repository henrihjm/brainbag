import {
  buildSessionClearingCookie,
  readSessionCookie,
} from '../../../../auth/cookies';
import { deleteSession } from '../../../../auth/sessions';
import { getDb } from '../../../../db/single';

/**
 * POST /api/auth/logout — delete the session row the cookie points at and
 * clear the cookie. Idempotent: no cookie, or an already-invalid session,
 * still returns 204 with the clearing cookie.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = readSessionCookie(request.headers.get('cookie'));
  deleteSession(getDb(), secret);
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': buildSessionClearingCookie() },
  });
}
