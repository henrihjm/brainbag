import { describe, expect, it } from "vitest";

import {
  MAGIC_LINK_FAILURE_MESSAGE,
  SIGN_IN_FAILURE_MESSAGE,
  loginErrorMessage,
} from "@/lib/login-errors";

describe("loginErrorMessage", () => {
  it("is empty without an error code", () => {
    expect(loginErrorMessage(undefined)).toBe("");
    expect(loginErrorMessage("")).toBe("");
  });

  it.each([
    "no_code",
    "oauth_provider_not_found",
    "invalid_code",
    "unable_to_get_user_info",
    "email_does_not_match",
    "email_not_found",
    "email_not_verified",
  ])("maps the known callback code %s to plain-language copy", (code) => {
    expect(loginErrorMessage(code)).not.toBe(SIGN_IN_FAILURE_MESSAGE);
    expect(loginErrorMessage(code)).toMatch(/try|account|verified|method/i);
  });

  it("falls back to generic retry copy for unknown codes", () => {
    expect(loginErrorMessage("something_unexpected")).toBe(SIGN_IN_FAILURE_MESSAGE);
  });
});

describe("failure copy", () => {
  it("keeps the social and magic-link failure messages distinct and readable", () => {
    expect(SIGN_IN_FAILURE_MESSAGE).toMatch(/try again/i);
    expect(MAGIC_LINK_FAILURE_MESSAGE).toMatch(/email/i);
  });
});
