import { describe, expect, it } from "vitest";

import { sessionView } from "@/lib/session-view";

describe("sessionView", () => {
  it("maps pending session state to loading", () => {
    expect(sessionView({ isPending: true })).toEqual({ kind: "loading" });
  });

  it("maps a session fetch failure to error", () => {
    expect(sessionView({ isPending: false, error: new Error("boom") })).toEqual({ kind: "error" });
  });

  it.each([undefined, null, {}, { name: "Henri", email: null }])(
    "maps session data without a usable email to signed-out",
    (user) => {
      expect(sessionView({ isPending: false, user })).toEqual({ kind: "signed-out" });
    },
  );

  it("maps a signed-in user to their identity", () => {
    expect(
      sessionView({ isPending: false, user: { name: "Henri", email: "henri@example.com" } }),
    ).toEqual({ kind: "signed-in", name: "Henri", email: "henri@example.com" });
  });

  it("falls back to the email when the provider returns no display name", () => {
    expect(
      sessionView({ isPending: false, user: { name: "  ", email: "henri@example.com" } }),
    ).toEqual({ kind: "signed-in", name: "henri@example.com", email: "henri@example.com" });
  });
});
