/**
 * The web session cookie: issued at login, cleared at logout, consumed by
 * `resolveSession`. `buildSessionCookie` output is a complete `Set-Cookie`
 * value — flags per spec §2: httpOnly, Secure, SameSite=Lax.
 */
export const SESSION_COOKIE_NAME = 'bb_session';

export function buildSessionCookie(secret: string, expiresAt: Date): string {
  // The secret is base64url — no `;`, spaces, or control characters — so no
  // cookie-escaping is needed.
  return [
    `${SESSION_COOKIE_NAME}=${secret}`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    `Expires=${expiresAt.toUTCString()}`,
  ].join('; ');
}

/** Mirror of `buildSessionCookie` that expires the cookie immediately. */
export function buildSessionClearingCookie(): string {
  return [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
    'Max-Age=0',
  ].join('; ');
}

/**
 * Extract the session secret from a `Cookie` header. Returns the raw value;
 * validation (existence, expiry) is `resolveSession`'s job.
 */
export function readSessionCookie(
  cookieHeader: string | null | undefined,
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const name = part.slice(0, separator).trim();
    if (name === SESSION_COOKIE_NAME) {
      return part.slice(separator + 1).trim();
    }
  }
  return undefined;
}
