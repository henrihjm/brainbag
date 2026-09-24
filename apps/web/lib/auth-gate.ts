// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Pure decision logic for the /app auth gate.
 *
 * The middleware (edge runtime) stays a thin adapter over these functions so
 * the gate is unit-testable without a server. Real session verification
 * arrives with the auth-core slice; this scaffold gates on cookie presence.
 */

/** Better Auth default session cookie, plus its secure-context variant. */
export const SESSION_COOKIE_CANDIDATES = [
  "better-auth.session_token",
  "__Secure-better-auth.session_token",
] as const;

export type GateDecision = { kind: "allow" } | { kind: "redirect"; url: string };

export function hasSessionCookie(cookieNames: readonly string[]): boolean {
  const present = new Set(cookieNames);
  return SESSION_COOKIE_CANDIDATES.some((name) => present.has(name));
}

export function gateAuthedRoute(input: {
  cookieNames: readonly string[];
  /** Path + query of the original request, e.g. "/app?tab=2". */
  destination: string;
  origin: string;
}): GateDecision {
  if (hasSessionCookie(input.cookieNames)) {
    return { kind: "allow" };
  }
  const login = new URL("/login", input.origin);
  login.searchParams.set("next", input.destination);
  return { kind: "redirect", url: login.toString() };
}
