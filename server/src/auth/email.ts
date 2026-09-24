/**
 * Email handling for web auth: normalization is part of the identity key —
 * `Alice@X.com` and `alice@x.com` are the same account. The syntax check is
 * deliberately modest (a sanity filter, not a validation regime); the
 * database's UNIQUE constraint is what actually guarantees uniqueness.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email);
}
