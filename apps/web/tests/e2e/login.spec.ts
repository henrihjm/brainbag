import { expect, test } from "@playwright/test";

/**
 * Hermetic verification of the magic-link flow: the send request is stubbed at
 * the network layer, so no email infrastructure exists. The playwright.config
 * webServer runs with placeholder RESEND credentials so the method renders
 * available — exactly as it will with real credentials.
 */
const MAGIC_LINK_ENDPOINT = "**/api/auth/sign-in/magic-link";

test("unconfigured providers render disabled with a setup-required hint", async ({ page }) => {
  await page.goto("/login");
  for (const name of ["Continue with Google", "Continue with GitHub", "Continue with Apple", "Continue with Microsoft"]) {
    await expect(page.getByRole("button", { name })).toBeDisabled();
  }
  // The e2e server runs with placeholder Resend credentials, so email sign-in
  // is the one configured method: its form renders instead of a disabled row.
  await expect(page.getByText("Setup required")).toHaveCount(4);
  await expect(page.getByLabel("Email address")).toBeVisible();
});

test("magic-link submit issues the send and lands in the check-your-inbox state", async ({ page }) => {
  let requestBody: { email?: string; callbackURL?: string } | undefined;
  await page.route(MAGIC_LINK_ENDPOINT, async (route) => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ status: true }),
    });
  });

  await page.goto("/login?next=/app/settings");
  await page.getByLabel("Email address").fill("henri@example.com");
  await page.getByRole("button", { name: "Send link" }).click();

  const confirmation = page.getByRole("status");
  await expect(confirmation).toContainText("Check your inbox");
  await expect(confirmation).toContainText("henri@example.com");
  // The destination survives the sign-in: the send carries it as callbackURL.
  expect(requestBody?.email).toBe("henri@example.com");
  expect(requestBody?.callbackURL).toBe("/app/settings");
});

test("a failed send shows a readable error and the form stays usable", async ({ page }) => {
  await page.route(MAGIC_LINK_ENDPOINT, (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Cannot send magic link" }),
    }),
  );

  await page.goto("/login");
  await page.getByLabel("Email address").fill("henri@example.com");
  await page.getByRole("button", { name: "Send link" }).click();

  // Next's route announcer also uses role="alert" — match the message text.
  await expect(page.getByText(/could not send the sign-in email/i)).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeEnabled();
});

test("a callback error lands back on /login with a plain-language banner", async ({ page }) => {
  await page.goto("/login?error=invalid_code&next=%2Fapp%2Fsettings");
  // Next's route announcer also uses role="alert" — match the message text.
  await expect(page.getByText(/failed or expired/i)).toBeVisible();
  // The destination survives the failure so a retry can still restore it.
  expect(new URL(page.url()).searchParams.get("next")).toBe("/app/settings");
});
