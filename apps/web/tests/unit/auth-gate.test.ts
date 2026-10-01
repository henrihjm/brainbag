// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";

import { gateAuthedRoute, hasSessionCookie } from "@/lib/auth-gate";

describe("hasSessionCookie", () => {
  it("recognizes the default Better Auth session cookie", () => {
    expect(hasSessionCookie(["better-auth.session_token"])).toBe(true);
  });

  it("recognizes the secure-context variant", () => {
    expect(hasSessionCookie(["__Secure-better-auth.session_token"])).toBe(true);
  });

  it("rejects unrelated cookies", () => {
    expect(hasSessionCookie(["theme", "other_app.session"])).toBe(false);
  });

  it("rejects an empty cookie set", () => {
    expect(hasSessionCookie([])).toBe(false);
  });
});

describe("gateAuthedRoute", () => {
  const origin = "https://pt.example.com";

  it("redirects unauthenticated visitors to /login with the destination preserved", () => {
    const decision = gateAuthedRoute({
      cookieNames: [],
      destination: "/app",
      origin,
    });
    expect(decision).toEqual({
      kind: "redirect",
      url: "https://pt.example.com/login?next=%2Fapp",
    });
  });

  it("preserves query strings in the preserved destination", () => {
    const decision = gateAuthedRoute({
      cookieNames: [],
      destination: "/app?tab=2",
      origin,
    });
    if (decision.kind !== "redirect") {
      throw new Error(`expected redirect, got ${decision.kind}`);
    }
    expect(new URL(decision.url).searchParams.get("next")).toBe("/app?tab=2");
  });

  it("allows requests that carry a session cookie", () => {
    const decision = gateAuthedRoute({
      cookieNames: ["better-auth.session_token"],
      destination: "/app",
      origin,
    });
    expect(decision).toEqual({ kind: "allow" });
  });
});
