import type { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { SESSION_COOKIE_NAME } from './auth/cookies';
import { middleware } from './middleware';

function request(path: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set('cookie', cookie);
  return new Request(`https://pt.example.com${path}`, {
    headers,
  }) as unknown as NextRequest;
}

describe('middleware', () => {
  it('redirects unauthenticated requests for protected paths to login', () => {
    const response = middleware(request('/graph'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://pt.example.com/login?next=%2Fgraph',
    );
  });

  it('allows requests carrying a session cookie (presence gate only)', () => {
    const response = middleware(
      request('/graph', `${SESSION_COOKIE_NAME}=abc`),
    );

    expect(response.status).toBe(200);
  });

  it('allows unprotected paths', () => {
    expect(middleware(request('/login')).status).toBe(200);
    expect(middleware(request('/api/auth/login')).status).toBe(200);
  });
});
