// Graph gates: the WebGL canvas is invisible to screen readers, so the
// surface must keep its accessible list alternative, and the layout must
// honor prefers-reduced-motion (spec verification table, graph row).
import { expect, test } from "@playwright/test";
import { resetStore } from "./store.mjs";
import { openDashboard } from "./helpers";

test.beforeAll(() => {
  resetStore();
});

test.describe("graph — accessible list alternative", () => {
  test("lists every node as a keyboard-operable button plus the edges", async ({ page }) => {
    await openDashboard(page, "Graph");
    const canvas = page.getByTestId("graph-canvas");
    await expect(canvas).toBeVisible();

    // The list alternative names its section and mirrors the node set.
    await expect(page.getByRole("heading", { name: /Notes in graph \(\d+\)/ })).toBeVisible();
    const nodeList = page
      .getByRole("list")
      .filter({ has: page.getByRole("button", { name: "Portable Knowledge Layer" }) });
    await expect(nodeList.getByRole("button", { name: "Portable Knowledge Layer" })).toBeVisible();

    // Edges are readable as text, not only drawn (node ids are store paths).
    await expect(page.getByRole("heading", { name: /Links \(\d+\)/ })).toBeVisible();
    await expect(page.getByText(/duplicate-a\.md → index\.md/)).toBeVisible();

    // A list button opens the note.
    await nodeList.getByRole("button", { name: "Portable Knowledge Layer" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Portable Knowledge Layer" })).toBeVisible();
  });
});

test.describe("graph — prefers-reduced-motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("freezes the layout to the circle and keeps the list alternative", async ({ page }) => {
    await openDashboard(page, "Graph");
    await expect(page.getByTestId("graph-canvas")).toBeVisible();
    await expect(page.locator("[data-layout]")).toHaveAttribute("data-layout", "circular");
    await expect(page.getByRole("heading", { name: /Notes in graph \(\d+\)/ })).toBeVisible();
  });
});

test.describe("graph — motion allowed", () => {
  test.use({ reducedMotion: "no-preference" });

  test("refines the layout when motion is fine", async ({ page }) => {
    await openDashboard(page, "Graph");
    await expect(page.getByTestId("graph-canvas")).toBeVisible();
    await expect(page.locator("[data-layout]")).toHaveAttribute("data-layout", "force");
  });
});
