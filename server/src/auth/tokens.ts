import { createHash, randomBytes, randomInt } from 'node:crypto';

/**
 * Token and code primitives for auth — spec (art_bnlQPtx5).
 *
 * Plaintext credentials exist exactly once: a `bgs_` device token is returned
 * to the minting call and never stored; an email code exists only in the
 * outbound email (or the SMTP-less log line). Everything at rest is the
 * sha256 hex digest, so lookups are by digest equality.
 */

export const DEVICE_TOKEN_PREFIX = 'bgs_';

/** A `bgs_` device token: 32 random bytes, base64url — ~192 bits of entropy. */
export function generateDeviceToken(): string {
  return DEVICE_TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

/** A browser-session token: 32 random bytes, base64url. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * A 6-digit email sign-in code. The 15-minute single-use expiry and the
 * per-email/per-IP issue rate limits are what make six digits sufficient —
 * a guessable code is worth one attempt, and guessing is rate-limited.
 */
export function generateOneTimeCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** sha256 hex digest — the at-rest form for tokens, codes, and session ids. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
