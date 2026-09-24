// Screenshot gate: committed per-page baselines at 1280 px. A diff fails the
// PR (spec: "committed per-page screenshots at 1280 px fail the PR on diff").
// The store is re-normalized first so mutations from other suites (keyboard
// save) can't shift baselines.
import { expect, test } from "@playwright/test";
import { resetStore } from "./store.mjs";
import { openDashboard } from "./helpers";

test.beforeAll(() => {
  resetStore();
});

test.describe("per-page screenshot baselines", () => {
  test("token gate", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Access token")).toBeVisible();
    await expect(page).toHaveScreenshot("token-gate.png");
  });

  test("browse", async ({ page }) => {
    await openDashboard(page, "Browse");
    await expect(page.getByRole("list", { name: "Notes" })).toBeVisible();
    await expect(page).toHaveScreenshot("browse.png");
  });

  test("search", async ({ page }) => {
    await openDashboard(page, "Search");
    await page.getByLabel("Search notes").fill("knowledge");
    await expect(page.getByRole("list", { name: "Search results" })).toBeVisible();
    await expect(page).toHaveScreenshot("search.png");
  });

  test("graph", async ({ page }) => {
    await openDashboard(page, "Graph");
    const canvas = page.getByTestId("graph-canvas");
    await expect(canvas).toBeVisible();
    await expect(page.locator("[data-layout]")).toHaveAttribute("data-layout", "force");
    await expect(page).toHaveScreenshot("graph.png");
  });

  test("timeline", async ({ page }) => {
    await openDashboard(page, "Timeline");
    await expect(page.getByRole("heading", { level: 3 }).first()).toBeVisible();
    await expect(page).toHaveScreenshot("timeline.png");
  });

  test("health", async ({ page }) => {
    await openDashboard(page, "Health");
    await expect(page.getByRole("heading", { name: /Stale/ })).toBeVisible();
    await expect(page).toHaveScreenshot("health.png");
  });

  test("capture", async ({ page }) => {
    await openDashboard(page, "Capture");
    await expect(page.getByRole("form", { name: "Capture a note" })).toBeVisible();
    await expect(page).toHaveScreenshot("capture.png");
  });

  test("note detail", async ({ page }) => {
    await openDashboard(page, "Browse");
    await page
      .getByRole("list", { name: "Notes" })
      .getByRole("button", { name: /Portable Knowledge Layer/ })
      .click();
    await expect(page.getByRole("heading", { name: "Portable Knowledge Layer" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-detail.png");
  });

  test("note editor", async ({ page }) => {
    await openDashboard(page, "Browse");
    await page
      .getByRole("list", { name: "Notes" })
      .getByRole("button", { name: /Portable Knowledge Layer/ })
      .click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Note body" })).toBeVisible();
    await expect(page).toHaveScreenshot("note-editor.png");
  });
});
