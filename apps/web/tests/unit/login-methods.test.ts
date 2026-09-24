import { describe, expect, it } from "vitest";

import { parseEnv, providerAvailability } from "@/lib/env";
import { MAGIC_LINK_ID, loginMethods } from "@/lib/login-methods";

/**
 * The UI model must mirror the env gate: exactly five methods in spec order,
 * available exactly when the server could honor them. Hermetic: inputs are
 * constructed, nothing is contacted.
 */
const VALID_CORE: Record<string, string | undefined> = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/brainbag_test",
  BETTER_AUTH_SECRET: "unit-test-secret-0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "http://localhost:3000",
};

describe("loginMethods", () => {
  it("always renders the five methods in spec order, even with no configuration", () => {
    const methods = loginMethods(providerAvailability(parseEnv(VALID_CORE)));
    expect(methods.map((method) => method.kind === "social" ? method.provider : MAGIC_LINK_ID)).toEqual([
      "google",
      "github",
      "apple",
      "microsoft",
      MAGIC_LINK_ID,
    ]);
    expect(methods.every((method) => !method.available)).toBe(true);
  });

  it("labels the social methods for display", () => {
    const methods = loginMethods(providerAvailability(parseEnv(VALID_CORE)));
    expect(methods.map((method) => method.label)).toEqual([
      "Google",
      "GitHub",
      "Apple",
      "Microsoft",
      "Email magic link",
    ]);
  });

  it("marks exactly the configured methods available", () => {
    const methods = loginMethods(
      providerAvailability(
        parseEnv({
          ...VALID_CORE,
          GOOGLE_CLIENT_ID: "g-id",
          GOOGLE_CLIENT_SECRET: "g-secret",
          RESEND_API_KEY: "re_placeholder",
          EMAIL_FROM: "noreply@brainbag.dev",
        }),
      ),
    );
    const byId = methods.map((method) => [method.kind === "social" ? method.provider : MAGIC_LINK_ID, method.available]);
    expect(byId).toEqual([
      ["google", true],
      ["github", false],
      ["apple", false],
      ["microsoft", false],
      [MAGIC_LINK_ID, true],
    ]);
  });
});
