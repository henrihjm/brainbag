import { NextResponse, type NextRequest } from 'next/server';

import { protectionDecision } from './auth/protection';

/**
 * Next.js middleware — thin shim over the pure `protectionDecision` gate
 * (which lives in src/auth/protection.ts and carries the tests).
 */
export function middleware(request: NextRequest): Response {
  const decision = protectionDecision(
    new URL(request.url).pathname,
    request.headers.get('cookie'),
  );
  if (decision.kind === 'redirect') {
    return NextResponse.redirect(new URL(decision.location, request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/graph/:path*', '/tokens/:path*', '/connect/:path*'],
};
