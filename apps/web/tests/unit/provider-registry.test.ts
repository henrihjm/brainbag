// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { expect, it, describe } from "vitest";

import { magicLinkConfigured, parseEnv, socialProviderRegistry } from "@/lib/env";

/**
 * The registry must match the env gate exactly: a provider is registered
 * when — and only when — both of its credential variables exist. Hermetic:
 * inputs are constructed, nothing is contacted.
 */

const VALID_CORE: Record<string, string | undefined> = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/brainbag_test",
  BETTER_AUTH_SECRET: "unit-test-secret-0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("socialProviderRegistry", () => {
  it("is empty when no provider credentials are configured", () => {
    expect(socialProviderRegistry(parseEnv(VALID_CORE))).toEqual({});
  });

  it("registers exactly the providers with complete credential pairs", () => {
    const registry = socialProviderRegistry(
      parseEnv({
        ...VALID_CORE,
        GOOGLE_CLIENT_ID: "g-id",
        GOOGLE_CLIENT_SECRET: "g-secret",
        GITHUB_CLIENT_ID: "gh-id",
        GITHUB_CLIENT_SECRET: "gh-secret",
      }),
    );
    expect(Object.keys(registry).sort()).toEqual(["github", "google"]);
    expect(registry.google).toEqual({ clientId: "g-id", clientSecret: "g-secret" });
    expect(registry.github).toEqual({ clientId: "gh-id", clientSecret: "gh-secret" });
    expect(registry.apple).toBeUndefined();
    expect(registry.microsoft).toBeUndefined();
  });

  it.each([
    ["google", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    ["github", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
    ["apple", "APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET"],
    ["microsoft", "MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"],
  ] as const)(
    "registers %s alone when only its pair is configured",
    (provider, idKey, secretKey) => {
      const registry = socialProviderRegistry(
        parseEnv({ ...VALID_CORE, [idKey]: "id", [secretKey]: "secret" }),
      );
      expect(Object.keys(registry)).toEqual([provider]);
      expect(registry[provider]).toEqual({ clientId: "id", clientSecret: "secret" });
    },
  );

  it("matches the env gate: half a pair can never reach the registry", () => {
    // parseEnv rejects half pairs first, so no env can yield a one-sided gate
    expect(() =>
      parseEnv({ ...VALID_CORE, APPLE_CLIENT_ID: "apple-id" }),
    ).toThrow(/APPLE_CLIENT_ID and APPLE_CLIENT_SECRET must be set together/);
  });
});

describe("magicLinkConfigured", () => {
  it("is false without the Resend pair", () => {
    expect(magicLinkConfigured(parseEnv(VALID_CORE))).toBe(false);
  });

  it("is true when both RESEND_API_KEY and EMAIL_FROM are set", () => {
    expect(
      magicLinkConfigured(
        parseEnv({
          ...VALID_CORE,
          RESEND_API_KEY: "re_placeholder",
          EMAIL_FROM: "noreply@brainbag.dev",
        }),
      ),
    ).toBe(true);
  });
});
