// Session gate (Next.js 16's renamed middleware convention — the file is
// `proxy.ts` with a `proxy` export; `middleware.ts` is deprecated here).
//
// Convenience layer only, per the spec: it bounces obviously-anonymous
// requests so users never see a flash of a protected page. The security
// boundaries are the session checks at the render and action layers
// (lib/require-role.ts) — a forged or stale cookie passes this check and
// is still caught there.
import { NextResponse, type NextRequest } from "next/server";

// Auth.js v5 JWT session cookie — plain over http, __Secure- prefixed
// over https.
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"] as const;

export function proxy(request: NextRequest) {
  const hasSessionCookie = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSessionCookie) return NextResponse.next();

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  // Everything except /login, the Auth.js API routes, and Next.js
  // internals/static assets.
  matcher: [
    "/((?!login$|login/|api/auth|_next/static|_next/image|favicon\\.ico|[^?]*\\.svg$).*)",
  ],
};
