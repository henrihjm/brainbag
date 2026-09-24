/**
 * Shared plumbing for the auth route handlers: request-body parsing and JSON
 * responses. Kept here so the route files stay thin and the logic is
 * directly unit-testable without the Next.js runtime.
 */
export type Credentials = { email: string; password: string };

/**
 * Read `{ email, password }` from a JSON request body. Returns null for
 * anything else — malformed JSON, non-object bodies, non-string fields —
 * which callers map to a 400.
 */
export async function readCredentials(
  request: Request,
): Promise<Credentials | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  const { email, password } = record;
  if (typeof email !== 'string' || typeof password !== 'string') return null;
  return { email, password };
}

export function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
