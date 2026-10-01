// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { middleware } from "@/middleware";

function request(path: string, cookies: Record<string, string> = {}): NextRequest {
  const req = new NextRequest(new URL(path, "http://localhost:3000"));
  for (const [name, value] of Object.entries(cookies)) {
    req.cookies.set(name, value);
  }
  return req;
}

describe("middleware", () => {
  it("redirects unauthenticated /app requests to /login preserving the destination", () => {
    const response = middleware(request("/app"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/app");
  });

  it("passes through requests carrying a session cookie", () => {
    const response = middleware(
      request("/app", { "better-auth.session_token": "placeholder" })
    );
    expect(response.status).toBe(200);
  });
});
