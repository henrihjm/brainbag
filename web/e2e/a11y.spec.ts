// A11y gate: axe-core over every surface state, zero WCAG 2.1 AA violations
// allowed (spec: "axe-core per page must report zero WCAG 2.1 AA violations").
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { resetStore } from "./store.mjs";
import { openDashboard } from "./helpers";

test.beforeAll(() => {
  resetStore();
});

// Accessibility tree states: the six surfaces, a note open, the editor, and
// the unauthenticated token gate. Each is what a screen-reader user meets.
const SURFACES = ["Browse", "Search", "Graph", "Timeline", "Health", "Capture"] as const;

async function scan(page: Parameters<typeof openDashboard>[0], name: string) {
  // Full WCAG AA set (2.0 + 2.1): axe 4.13 tags color-contrast under
  // wcag2aa (2.0) — the 2.1-only tag list silently drops contrast checks.
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  // rule "incomplete" results are not violations; only violations gate.
  expect(results.violations, `${name}: WCAG 2.1 AA violations`).toEqual([]);
}

test.describe("axe-core WCAG 2.1 AA", () => {
  test("token gate", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Access token")).toBeVisible();
    await scan(page, "token gate");
  });

  for (const surface of SURFACES) {
    test(surface.toLowerCase(), async ({ page }) => {
      await openDashboard(page, surface);
      await scan(page, surface.toLowerCase());
    });
  }

  test("note detail", async ({ page }) => {
    await openDashboard(page, "Browse");
    await page
      .getByRole("list", { name: "Notes" })
      .getByRole("button", { name: /Portable Knowledge Layer/ })
      .click();
    await expect(page.getByRole("heading", { name: "Portable Knowledge Layer" })).toBeVisible();
    await scan(page, "note detail");
  });

  test("note editor", async ({ page }) => {
    await openDashboard(page, "Browse");
    await page
      .getByRole("list", { name: "Notes" })
      .getByRole("button", { name: /Portable Knowledge Layer/ })
      .click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Note body" })).toBeVisible();
    await scan(page, "note editor");
  });

  test("search with results", async ({ page }) => {
    await openDashboard(page, "Search");
    await page.getByLabel("Search notes").fill("knowledge");
    await expect(page.getByRole("list", { name: "Search results" })).toBeVisible();
    await scan(page, "search with results");
  });
});
