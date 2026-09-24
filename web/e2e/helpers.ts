// Shared e2e helpers. Keep the token/port defaults in sync with
// e2e/store.mjs (plain .mjs — not type-importable).
import { expect, type Page } from "@playwright/test";

export const E2E_TOKEN = process.env.BB_E2E_TOKEN ?? "e2e-fixture-token";

/** The six-surface nav in the header. */
export function sectionsNav(page: Page) {
  return page.getByRole("navigation", { name: "Sections" });
}

/**
 * Open the dashboard with the one-time token and land on a surface.
 * The token auto-exchanges on load and must be gone from the URL afterwards.
 */
export async function openDashboard(page: Page, surface: string): Promise<void> {
  await page.goto(`/?token=${E2E_TOKEN}`);
  await expect(sectionsNav(page)).toBeVisible();
  await expect(page).not.toHaveURL(/token=/);
  if (surface !== "Browse") {
    await sectionsNav(page).getByRole("button", { name: surface }).click();
  }
}
