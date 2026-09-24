import { describe, expect, it } from 'vitest';

import {
  SESSION_COOKIE_NAME,
  buildSessionClearingCookie,
  buildSessionCookie,
  readSessionCookie,
} from './cookies';

const EXPIRES = new Date('2026-10-24T00:00:00.000Z');

describe('buildSessionCookie', () => {
  it('carries the required flags — HttpOnly, Secure, SameSite=Lax', () => {
    const cookie = buildSessionCookie('secret-1', EXPIRES);

    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=secret-1`);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain(`Expires=${EXPIRES.toUTCString()}`);
  });
});

describe('buildSessionClearingCookie', () => {
  it('expires the cookie immediately', () => {
    expect(buildSessionClearingCookie()).toContain('Max-Age=0');
  });
});

describe('readSessionCookie', () => {
  it('reads the session secret from a multi-cookie header', () => {
    const header = `other=1; ${buildSessionCookie('secret-1', EXPIRES)}`;
    expect(readSessionCookie(header)).toBe('secret-1');
  });

  it('returns undefined when absent', () => {
    expect(readSessionCookie(null)).toBeUndefined();
    expect(readSessionCookie(undefined)).toBeUndefined();
    expect(readSessionCookie('other=1')).toBeUndefined();
  });

  it('round-trips through buildSessionCookie', () => {
    const cookie = buildSessionCookie('secret-1', EXPIRES);
    expect(readSessionCookie(cookie)).toBe('secret-1');
  });
});
