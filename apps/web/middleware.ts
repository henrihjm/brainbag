// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { NextResponse, type NextRequest } from "next/server";

import { gateAuthedRoute } from "@/lib/auth-gate";

/**
 * Guards the protected /app surface. Unauthenticated visitors are sent to
 * /login with the original destination preserved for post-login return.
 */
export function middleware(request: NextRequest) {
  const decision = gateAuthedRoute({
    cookieNames: request.cookies.getAll().map((cookie) => cookie.name),
    destination: request.nextUrl.pathname + request.nextUrl.search,
    origin: request.nextUrl.origin,
  });

  if (decision.kind === "allow") {
    return NextResponse.next();
  }
  return NextResponse.redirect(decision.url);
}

export const config = {
  matcher: ["/app", "/app/:path*"],
};
