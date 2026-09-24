// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoginSurface } from "@/app/login/login-surface";
import { parseEnv, providerAvailability } from "@/lib/env";
import { MAGIC_LINK_FAILURE_MESSAGE, loginErrorMessage } from "@/lib/login-errors";
import { loginMethods } from "@/lib/login-methods";
import { callbackErrorUrl } from "@/lib/login-navigation";

/**
 * Rendering tests for the env-gated login surface: five methods always render,
 * unconfigured ones stay inert with a setup-required hint, and the interactive
 * methods wire the preserved destination through. The auth client is mocked —
 * no network, no server.
 */
const { signInSocial, signInMagicLink } = vi.hoisted(() => ({
  signInSocial: vi.fn(),
  signInMagicLink: vi.fn(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: {
      social: signInSocial,
      magicLink: signInMagicLink,
    },
  },
}));

const VALID_CORE: Record<string, string | undefined> = {
  DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/brainbag_test",
  BETTER_AUTH_SECRET: "unit-test-secret-0123456789abcdef0123456789abcdef",
  BETTER_AUTH_URL: "http://localhost:3000",
};

function renderLogin(overrides: Record<string, string | undefined> = {}, initialError = "", next = "/app") {
  const availability = providerAvailability(parseEnv({ ...VALID_CORE, ...overrides }));
  return render(
    <LoginSurface methods={loginMethods(availability)} initialError={initialError} next={next} />,
  );
}

beforeEach(() => {
  signInSocial.mockReset();
  signInMagicLink.mockReset();
});

afterEach(cleanup);

describe("env-gated methods", () => {
  it("renders all five methods disabled with a setup-required hint when nothing is configured", () => {
    renderLogin();
    for (const label of ["Continue with Google", "Continue with GitHub", "Continue with Apple", "Continue with Microsoft", "Continue with email"]) {
      expect(screen.getByRole("button", { name: label })).toBeDisabled();
    }
    expect(screen.getAllByText("Setup required")).toHaveLength(5);
  });

  it("enables exactly the methods the env gate registers", () => {
    renderLogin({
      GOOGLE_CLIENT_ID: "g-id",
      GOOGLE_CLIENT_SECRET: "g-secret",
      GITHUB_CLIENT_ID: "gh-id",
      GITHUB_CLIENT_SECRET: "gh-secret",
    });
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Continue with Apple" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with Microsoft" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with email" })).toBeDisabled();
  });

  it("starts the social redirect with the preserved destination and an error return", async () => {
    signInSocial.mockResolvedValue({ error: null });
    renderLogin(
      { GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret" },
      "",
      "/app/settings",
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => {
      expect(signInSocial).toHaveBeenCalledWith({
        provider: "google",
        callbackURL: "/app/settings",
        errorCallbackURL: callbackErrorUrl("/app/settings"),
      });
    });
  });

  it("maps a callback error into the plain-language banner", () => {
    renderLogin({}, loginErrorMessage("invalid_code"));
    expect(screen.getByRole("alert")).toHaveTextContent(/failed or expired/i);
  });
});

describe("magic-link flow", () => {
  it("sends the request and lands in the check-your-inbox state", async () => {
    signInMagicLink.mockResolvedValue({ error: null });
    renderLogin({ RESEND_API_KEY: "re_placeholder", EMAIL_FROM: "noreply@brainbag.dev" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "henri@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send link" }));
    await waitFor(() => {
      expect(signInMagicLink).toHaveBeenCalledWith({
        email: "henri@example.com",
        callbackURL: "/app",
        errorCallbackURL: callbackErrorUrl("/app"),
      });
    });
    const confirmation = await screen.findByRole("status");
    expect(confirmation).toHaveTextContent("Check your inbox");
    expect(confirmation).toHaveTextContent("henri@example.com");
  });

  it("shows a readable failure and keeps the form usable", async () => {
    signInMagicLink.mockResolvedValue({ error: { message: "send failed" } });
    renderLogin({ RESEND_API_KEY: "re_placeholder", EMAIL_FROM: "noreply@brainbag.dev" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "henri@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send link" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(MAGIC_LINK_FAILURE_MESSAGE);
    });
    expect(screen.getByLabelText("Email address")).toBeEnabled();
  });

  it("returns to the form from the confirmation state", async () => {
    signInMagicLink.mockResolvedValue({ error: null });
    renderLogin({ RESEND_API_KEY: "re_placeholder", EMAIL_FROM: "noreply@brainbag.dev" });
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "henri@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send link" }));
    await screen.findByRole("status");
    fireEvent.click(screen.getByRole("button", { name: "Use a different email" }));
    expect(screen.getByLabelText("Email address")).toBeVisible();
  });
});
