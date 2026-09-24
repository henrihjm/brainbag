import { jsonResponse, readCredentials } from '../../../../auth/http';
import { registerUser } from '../../../../auth/register';
import { getDb } from '../../../../db/single';

/**
 * POST /api/auth/register — create an account (spec §2). No session is
 * issued here: registration and login are separate steps, so "first login
 * works immediately after register" holds and distinct session rows are the
 * product of logins only.
 */
export async function POST(request: Request): Promise<Response> {
  const credentials = await readCredentials(request);
  if (!credentials) return jsonResponse({ error: 'invalid_body' }, 400);

  const result = await registerUser(getDb(), credentials);
  if (!result.ok) {
    const status = result.error === 'duplicate_email' ? 409 : 400;
    return jsonResponse({ error: result.error }, status);
  }

  return jsonResponse(
    { user: { id: result.user.id, email: result.user.email } },
    201,
  );
}
