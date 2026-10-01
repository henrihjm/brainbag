// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { expect, test } from "@playwright/test";

// Must match the webServer URL in playwright.config.ts (addCookies needs an absolute origin).
const BASE_URL = "http://127.0.0.1:3000";
// The middleware gate recognizes the Better Auth session cookie (lib/auth-gate.ts).
const SESSION_COOKIE = "better-auth.session_token";

test("unauthenticated visitors are redirected to /login with the destination preserved", async ({
  page,
}) => {
  await page.goto("/app");
  const url = new URL(page.url());
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/app");
  await expect(page.getByRole("heading", { name: /sign in/i })).toBeVisible();
});

test("deep links preserve the full original destination", async ({ page }) => {
  await page.goto("/app/settings");
  const url = new URL(page.url());
  expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/app/settings");
});

test("a session cookie holder reaches the protected shell", async ({ page }) => {
  await page.context().addCookies([
    { name: SESSION_COOKIE, value: "placeholder-session", url: BASE_URL },
  ]);
  await page.goto("/app");
  expect(new URL(page.url()).pathname).toBe("/app");
  await expect(page.getByRole("heading", { name: /app shell/i })).toBeVisible();
});
