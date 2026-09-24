import { describe, expect, it } from "vitest";

import { DEFAULT_SIGNED_IN_PATH, callbackErrorUrl, sanitizeDestination } from "@/lib/login-navigation";

describe("sanitizeDestination", () => {
  it("keeps rooted relative paths", () => {
    expect(sanitizeDestination("/app")).toBe("/app");
    expect(sanitizeDestination("/app/settings?tab=2")).toBe("/app/settings?tab=2");
  });

  it.each([
    ["/app", "https://evil.example/grab"],
    ["/app", "//evil.example"],
    ["/app", "javascript:alert(1)"],
    ["/app", "app/settings"],
    ["/app", ""],
  ])("falls back to /app for the non-same-origin destination %j", (expected, raw) => {
    expect(sanitizeDestination(raw)).toBe(expected);
  });

  it("falls back when no destination is given", () => {
    expect(sanitizeDestination(undefined)).toBe(DEFAULT_SIGNED_IN_PATH);
  });
});

describe("callbackErrorUrl", () => {
  it("returns to /login with the destination preserved for a retry", () => {
    expect(callbackErrorUrl("/app/settings")).toBe("/login?next=%2Fapp%2Fsettings");
  });
});
