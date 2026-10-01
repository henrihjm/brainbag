// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { expect, it, describe, vi } from "vitest";

import { parseEnv } from "@/lib/env";

/**
 * Hermetic: parseEnv validates constructed inputs only — no Postgres, no
 * network. The boot test stubs process.env and re-imports the module.
 */

const VALID_CORE: Record<string, string | undefined> = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/brainbag_test",
  BETTER_AUTH_SECRET: "unit-test-secret-0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("parseEnv", () => {
  it("accepts the required core variables with no providers configured", () => {
    const env = parseEnv(VALID_CORE);
    expect(env.DATABASE_URL).toBe(VALID_CORE.DATABASE_URL);
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(env.RESEND_API_KEY).toBeUndefined();
  });

  it("accepts a complete provider pair alongside the core", () => {
    const env = parseEnv({
      ...VALID_CORE,
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-secret",
    });
    expect(env.GOOGLE_CLIENT_ID).toBe("g-id");
    expect(env.GOOGLE_CLIENT_SECRET).toBe("g-secret");
  });

  it.each(["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"] as const)(
    "fails boot with a named error when %s is missing",
    (variable) => {
      const input = { ...VALID_CORE };
      delete input[variable];
      expect(() => parseEnv(input)).toThrow(new RegExp(variable));
    },
  );

  it("fails boot when BETTER_AUTH_SECRET is too short", () => {
    expect(() => parseEnv({ ...VALID_CORE, BETTER_AUTH_SECRET: "short" })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it.each([
    ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    ["APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET"],
    ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
  ] as const)(
    "fails boot with a named error when %s is set without %s",
    (id, secret) => {
      expect(() => parseEnv({ ...VALID_CORE, [id]: "half-a-pair" })).toThrow(
        new RegExp(`${id} and ${secret} must be set together`),
      );
    },
  );

  it("fails boot when a secret is set without its client id", () => {
    expect(() => parseEnv({ ...VALID_CORE, GOOGLE_CLIENT_SECRET: "orphan" })).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("fails boot when RESEND_API_KEY is set without EMAIL_FROM", () => {
    expect(() => parseEnv({ ...VALID_CORE, RESEND_API_KEY: "re_placeholder" })).toThrow(
      /RESEND_API_KEY and EMAIL_FROM must be set together/,
    );
  });

  it("accepts the Resend pair when set together", () => {
    const env = parseEnv({
      ...VALID_CORE,
      RESEND_API_KEY: "re_placeholder",
      EMAIL_FROM: "noreply@brainbag.dev",
    });
    expect(env.EMAIL_FROM).toBe("noreply@brainbag.dev");
  });
});

describe("getEnv boot behavior", () => {
  it("first use fails with a named error when core env is missing", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", "");
    const { getEnv } = await import("@/lib/env");
    expect(() => getEnv()).toThrow(/Invalid auth environment: DATABASE_URL/);
    vi.unstubAllEnvs();
  });

  it("caches the parsed environment across calls", async () => {
    vi.resetModules();
    vi.stubEnv("DATABASE_URL", VALID_CORE.DATABASE_URL!);
    vi.stubEnv("BETTER_AUTH_SECRET", VALID_CORE.BETTER_AUTH_SECRET!);
    vi.stubEnv("BETTER_AUTH_URL", VALID_CORE.BETTER_AUTH_URL!);
    const { getEnv } = await import("@/lib/env");
    expect(getEnv()).toBe(getEnv());
    vi.unstubAllEnvs();
  });
});
