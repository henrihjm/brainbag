import { expect, test, type Page } from "@playwright/test";

// Seeded demo credentials (see prisma/seed.ts). E2E runs against the
// seeded SQLite database produced by `prisma migrate deploy && prisma db seed`.
const ADMIN = { email: "admin@brainbag.dev", password: "admin-brainbag-demo" };
const STAFF = { email: "staff@brainbag.dev", password: "staff-brainbag-demo" };

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("auth gate (spec AC 1)", () => {
  test("anonymous visitor hitting / is redirected to /login?next=%2F", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login\?next=%2F$/);
    // The login page renders the brand card and no product data.
    await expect(page.getByRole("heading", { name: "brainbag" })).toBeVisible();
  });

  test("anonymous visitor hitting a nested protected path preserves ?next", async ({
    page,
  }) => {
    await page.goto("/entries");
    await expect(page).toHaveURL(/\/login\?next=%2Fentries$/);
  });

  test("bad credentials show an inline error and stay on /login", async ({
    page,
  }) => {
    await signIn(page, ADMIN.email, "not-the-password");
    // getByRole("alert") would also match Next's route announcer div —
    // assert on the message itself.
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("unknown email shows the same inline error (no user enumeration)", async ({
    page,
  }) => {
    await signIn(page, "nobody@brainbag.dev", "whatever-password");
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
  });

  test("admin signs in, lands on the originally requested path, session cookie set", async ({
    page,
  }) => {
    await page.goto("/");
    await signIn(page, ADMIN.email, ADMIN.password);
    await page.waitForURL((url) => url.pathname === "/");
    const cookies = await page.context().cookies();
    expect(
      cookies.some((c) => c.name === "authjs.session-token"),
    ).toBe(true);
  });

  test("staff signs in the same way", async ({ page }) => {
    await signIn(page, STAFF.email, STAFF.password);
    await page.waitForURL((url) => url.pathname === "/");
    const cookies = await page.context().cookies();
    expect(
      cookies.some((c) => c.name === "authjs.session-token"),
    ).toBe(true);
  });
});
