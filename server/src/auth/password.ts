import { hash, verify } from '@node-rs/argon2';
import type { Algorithm } from '@node-rs/argon2';

/**
 * Web password primitives — spec §2: argon2id, minimum length 10.
 *
 * The length floor is a registration-time policy (`validatePassword`); login
 * never length-checks, so old rows keep verifying even if the policy tightens.
 */
export const MIN_PASSWORD_LENGTH = 10;

export function validatePassword(password: string): boolean {
  return password.length >= MIN_PASSWORD_LENGTH;
}

// argon2id per the spec (locked decision #3). @node-rs/argon2's default
// already is argon2id (m=19456, t=2, p=1 — the OWASP-recommended parameters);
// stated explicitly so the guarantee does not silently depend on library
// defaults. Algorithm is a const enum, so the member itself cannot be read
// under isolatedModules — the value (Argon2id = 2) is pinned by the test
// asserting the `$argon2id$` prefix.
export function hashPassword(password: string): Promise<string> {
  return hash(password, { algorithm: 2 satisfies Algorithm });
}

// Throws on a malformed stored hash — corrupt data should fail loudly (a 500
// that surfaces), not masquerade as bad credentials.
export function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  return verify(passwordHash, password);
}
