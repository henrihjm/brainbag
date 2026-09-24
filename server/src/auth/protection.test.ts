import { describe, expect, it } from 'vitest';

import { SESSION_COOKIE_NAME } from './cookies';
import {
  LOGIN_PATH,
  PROTECTED_PREFIXES,
  isProtectedPath,
  protectionDecision,
} from './protection';

describe('isProtectedPath', () => {
  it('matches each protected prefix and its subpaths', () => {
    for (const prefix of PROTECTED_PREFIXES) {
      expect(isProtectedPath(prefix)).toBe(true);
      expect(isProtectedPath(`${prefix}/sub/path`)).toBe(true);
    }
  });

  it('does not match lookalike or unprotected paths', () => {
    expect(isProtectedPath('/graphite')).toBe(false);
    expect(isProtectedPath('/')).toBe(false);
    expect(isProtectedPath('/api/auth/login')).toBe(false);
  });
});

describe('protectionDecision', () => {
  it('redirects an unauthenticated request to login, carrying next', () => {
    expect(protectionDecision('/graph', null)).toEqual({
      kind: 'redirect',
      location: `${LOGIN_PATH}?next=${encodeURIComponent('/graph')}`,
    });
  });

  it('encodes the full subpath in next', () => {
    expect(protectionDecision('/tokens/tok-1', undefined)).toEqual({
      kind: 'redirect',
      location: `${LOGIN_PATH}?next=${encodeURIComponent('/tokens/tok-1')}`,
    });
  });

  it('allows a request carrying a session cookie — presence gate only; validation is resolveSession’s job', () => {
    const cookieHeader = `${SESSION_COOKIE_NAME}=whatever`;
    expect(protectionDecision('/graph', cookieHeader)).toEqual({
      kind: 'allow',
    });
  });

  it('allows unprotected paths regardless of cookies', () => {
    expect(protectionDecision('/login', null)).toEqual({ kind: 'allow' });
    expect(protectionDecision('/api/auth/login', null)).toEqual({
      kind: 'allow',
    });
  });
});
