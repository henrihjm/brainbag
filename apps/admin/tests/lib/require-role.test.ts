// Pins the RBAC gate's three behaviors from the spec: unauthenticated →
// redirect to /login, wrong role → forbidden (403), allowed role →
// session returned untouched. next/navigation's redirect()/forbidden()
// throw in real Next; the mocks mimic that control flow so the gate's
// return-after-deny invariant is actually exercised.
import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirectMock, forbiddenMock, authMock } = vi.hoisted(() => ({
  redirectMock: vi.fn(),
  forbiddenMock: vi.fn(),
  authMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  forbidden: forbiddenMock,
}));

vi.mock("@/auth", () => ({ auth: authMock }));

import { requireRole } from "@/lib/require-role";

function sessionWith(role: "ADMIN" | "STAFF") {
  return { user: { id: "user_1", name: "Demo", email: "demo@brainbag.dev", role } };
}

beforeEach(() => {
  redirectMock.mockReset();
  forbiddenMock.mockReset();
  redirectMock.mockImplementation((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  });
  forbiddenMock.mockImplementation(() => {
    throw new Error("FORBIDDEN");
  });
});

describe("requireRole", () => {
  it("redirects to /login when there is no session", async () => {
    authMock.mockResolvedValue(null);
    await expect(requireRole("ADMIN")).rejects.toThrow("REDIRECT:/login");
    expect(forbiddenMock).not.toHaveBeenCalled();
  });

  it("redirects to /login when the session has no user", async () => {
    authMock.mockResolvedValue({ user: null });
    await expect(requireRole("ADMIN", "STAFF")).rejects.toThrow("REDIRECT:/login");
  });

  it("forbids a STAFF session from an ADMIN-only surface", async () => {
    authMock.mockResolvedValue(sessionWith("STAFF"));
    await expect(requireRole("ADMIN")).rejects.toThrow("FORBIDDEN");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("forbids when the session carries no role", async () => {
    authMock.mockResolvedValue({
      user: { id: "user_1", name: "Demo", email: "demo@brainbag.dev" },
    });
    await expect(requireRole("ADMIN")).rejects.toThrow("FORBIDDEN");
  });

  it("allows an ADMIN into an ADMIN-only surface", async () => {
    const session = sessionWith("ADMIN");
    authMock.mockResolvedValue(session);
    await expect(requireRole("ADMIN")).resolves.toBe(session);
    expect(redirectMock).not.toHaveBeenCalled();
    expect(forbiddenMock).not.toHaveBeenCalled();
  });

  it("allows STAFF when STAFF is in the allowed set", async () => {
    const session = sessionWith("STAFF");
    authMock.mockResolvedValue(session);
    await expect(requireRole("ADMIN", "STAFF")).resolves.toBe(session);
  });
});
