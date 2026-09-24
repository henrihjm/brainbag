import { describe, expect, it } from 'vitest';

import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  validatePassword,
  verifyPassword,
} from './password';

describe('validatePassword', () => {
  it('requires the minimum length', () => {
    expect(validatePassword('')).toBe(false);
    expect(validatePassword('x'.repeat(MIN_PASSWORD_LENGTH - 1))).toBe(false);
    expect(validatePassword('x'.repeat(MIN_PASSWORD_LENGTH))).toBe(true);
  });
});

describe('hashPassword / verifyPassword', () => {
  it('produces an argon2id PHC string that verifies', async () => {
    const hash = await hashPassword('correct horse battery staple');

    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(
      true,
    );
    expect(await verifyPassword(hash, 'wrong password')).toBe(false);
  });
});
