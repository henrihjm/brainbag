import { readSessionCookie } from './cookies';

/**
 * Protected-path gate for the web app — spec §2 state table: an
 * unauthenticated browser request for a protected page is redirected to
 * `/login` (with `next` so login can return the user to where they were).
 *
 * Presence-only by design: the middleware never touches the database, so it
 * stays edge-safe. Real validation happens server-side per request via
 * `resolveSession`; a stale cookie passes the gate but fails the page, which
 * redirects to login again.
 */
export const PROTECTED_PREFIXES = ['/graph', '/tokens', '/connect'] as const;

export const LOGIN_PATH = '/login';

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export type ProtectionDecision =
  { kind: 'allow' } | { kind: 'redirect'; location: string };

export function protectionDecision(
  pathname: string,
  cookieHeader: string | null | undefined,
): ProtectionDecision {
  if (!isProtectedPath(pathname)) return { kind: 'allow' };
  if (readSessionCookie(cookieHeader) !== undefined) return { kind: 'allow' };
  return {
    kind: 'redirect',
    location: `${LOGIN_PATH}?next=${encodeURIComponent(pathname)}`,
  };
}
