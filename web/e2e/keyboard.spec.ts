// Keyboard-only pass (spec: "a keyboard-only pass walks list → note → edit →
// save"). No click() anywhere — every interaction is Tab/Arrow/Enter/typing,
// which is exactly what a keyboard-only user does.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openDashboard } from "./helpers";
import { STORE, resetStore } from "./store.mjs";

test.beforeAll(() => {
  resetStore();
});

test.afterAll(() => {
  // The save below mutates the temp store; restore it for anything that runs
  // after this suite.
  resetStore();
});

/**
 * Press Tab until `target` holds focus — the honest keyboard-only walk.
 * A screen-reader/keyboard user reaches the list by tabbing past the nav;
 * there is no programmatic shortcut on their keyboard either.
 */
async function tabUntilFocused(page: Page, target: Locator, maxTabs = 25) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press("Tab");
    const focused = await target.evaluate((el) => el === document.activeElement);
    if (focused) return;
  }
  await expect(target).toBeFocused();
}

test.describe("keyboard-only pass", () => {
  test("walks list → note → edit → save with keys only", async ({ page }) => {
    await openDashboard(page, "Browse");
    const noteList = page.getByRole("list", { name: "Notes" });

    // List: tab past the nav into the note list; the roving tabindex puts us
    // on the first row. Arrows move, Enter opens.
    await tabUntilFocused(page, noteList.getByRole("button", { name: /Broken Link/ }));
    await page.keyboard.press("ArrowDown");
    await expect(noteList.getByRole("button", { name: /Duplicate A/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Duplicate A" })).toBeVisible();

    // Note → editor: Tab to the Edit action, Enter. The textarea does not
    // autofocus, so the keyboard user Tabs into it — the walk must match.
    await tabUntilFocused(page, page.getByRole("button", { name: "Edit", exact: true }));
    await page.keyboard.press("Enter");
    const body = page.getByRole("textbox", { name: "Note body" });
    await tabUntilFocused(page, body);

    // Edit: type at the end of the draft.
    await page.keyboard.press("End");
    await page.keyboard.type(" Keyboard-added sentence.");

    // Save: Tab to the save action, Enter.
    await tabUntilFocused(page, page.getByRole("button", { name: "Save", exact: true }));
    await page.keyboard.press("Enter");
    await expect(page.getByRole("status")).toHaveText("Saved.");

    // The keystrokes really reached the store on disk.
    const onDisk = readFileSync(join(STORE, "concepts", "duplicate-a.md"), "utf8");
    expect(onDisk).toContain("Keyboard-added sentence.");

    // Back to the list the way a keyboard user leaves the editor ("Browse" in
    // the nav is a no-op here — the surface never changed when a note opened).
    await tabUntilFocused(page, page.getByRole("button", { name: "Close editor" }));
    await page.keyboard.press("Enter");
    await expect(noteList).toBeVisible();
  });

  test("arrow keys traverse every row and Home/End jump", async ({ page }) => {
    await openDashboard(page, "Browse");
    const noteList = page.getByRole("list", { name: "Notes" });
    await tabUntilFocused(page, noteList.getByRole("button", { name: /Broken Link/ }));
    const first = noteList.getByRole("button", { name: /Broken Link/ });

    await page.keyboard.press("End");
    const rows = noteList.getByRole("button");
    const last = await rows.count();
    await expect(rows.nth(last - 1)).toBeFocused();

    await page.keyboard.press("Home");
    await expect(first).toBeFocused();

    await page.keyboard.press("ArrowUp");
    await expect(first).toBeFocused(); // clamped at the top
  });
});
