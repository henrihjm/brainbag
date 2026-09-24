/** Destination used when no signed-in target is known. */
export const DEFAULT_SIGNED_IN_PATH = "/app";

/**
 * Restricts a `?next=` value to a same-origin relative path. Absolute and
 * protocol-relative URLs would turn the post-sign-in redirect into an open
 * redirect — anything that is not a rooted relative path falls back to /app.
 */
export function sanitizeDestination(raw?: string): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return DEFAULT_SIGNED_IN_PATH;
}

/**
 * Where Better Auth redirects on a failed callback: back to /login, keeping
 * the intended destination so a retry can still restore it. Better Auth
 * appends its own `error` query parameters to this URL.
 */
export function callbackErrorUrl(next: string): string {
  const params = new URLSearchParams({ next });
  return `/login?${params.toString()}`;
}
