// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppShell } from "@/app/app/app-shell";

/**
 * Rendering tests for the protected shell: each session state renders its own
 * response, and sign-out routes home. The auth client and router are mocked —
 * no network, no server.
 */
const { useSession, signOut, push } = vi.hoisted(() => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: { useSession, signOut },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

beforeEach(() => {
  push.mockReset();
});

afterEach(cleanup);

function renderShell() {
  return render(<AppShell />);
}

describe("AppShell states", () => {
  it("renders a skeleton while the session is loading", () => {
    useSession.mockReturnValue({ data: null, isPending: true, error: null, refetch: vi.fn() });
    renderShell();
    expect(screen.getByTestId("session-skeleton")).toBeVisible();
  });

  it("renders a retryable error when the session fetch fails", () => {
    const refetch = vi.fn();
    useSession.mockReturnValue({ data: null, isPending: false, error: new Error("boom"), refetch });
    renderShell();
    const retry = screen.getByRole("button", { name: "Retry" });
    expect(retry).toBeVisible();
    fireEvent.click(retry);
    expect(refetch).toHaveBeenCalledOnce();
  });

  it("renders a signed-out path when there is no session", () => {
    useSession.mockReturnValue({ data: null, isPending: false, error: null, refetch: vi.fn() });
    renderShell();
    expect(screen.getByRole("link", { name: /go to sign in/i })).toHaveAttribute("href", "/login");
  });

  it("shows the identity with a sign-out control when signed in", async () => {
    signOut.mockResolvedValue({});
    useSession.mockReturnValue({
      data: { user: { name: "Henri", email: "henri@example.com" } },
      isPending: false,
      error: null,
      refetch: vi.fn(),
    });
    renderShell();
    expect(screen.getByText("Henri")).toBeVisible();
    expect(screen.getByText("henri@example.com")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => {
      expect(signOut).toHaveBeenCalledOnce();
      expect(push).toHaveBeenCalledWith("/");
    });
  });
});
