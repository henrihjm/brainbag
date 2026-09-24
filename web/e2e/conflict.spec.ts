// Conflict drill (spec §Editing against concurrent writers): an MCP client,
// Obsidian, or git sync can change a note while it is open in the editor —
// the dashboard is one writer among several. Saving over a silently changed
// file is the failure this suite exists to prevent.
import { expect, test } from "@playwright/test";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { openDashboard } from "./helpers";
import { STORE } from "./store.mjs";

const NOTE = join(STORE, "concepts", "portable-knowledge-layer.md");

test.describe("editing against external writers", () => {
  test("a save over an externally changed file shows 409 side-by-side, then resolves", async ({
    page,
  }) => {
    await openDashboard(page, "Browse");
    await page
      .getByRole("list", { name: "Notes" })
      .getByRole("button", { name: /Portable Knowledge Layer/ })
      .click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();

    // Clean save first: the editor now holds the baseHash of version v2.
    const body = page.getByRole("textbox", { name: "Note body" });
    await body.fill("Draft written in the dashboard.\n");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
    expect(await page.getByRole("heading", { name: "On disk" }).count()).toBe(0);

    // Outside writer lands v3 on disk while the editor still holds v2's hash.
    appendFileSync(NOTE, "\nExternal line written behind the editor's back.\n");

    // The next save still carries v2's baseHash -> the API must refuse (409).
    await body.fill("Draft written in the dashboard.\nPlus an unrelated tweak.\n");
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // Side-by-side: the draft vs. the version now on disk. Nothing overwritten.
    await expect(page.getByRole("heading", { name: "Your draft" })).toBeVisible();
    const onDiskPane = page.locator("pre");
    await expect(onDiskPane).toContainText("External line written behind the editor's back");
    await expect(page.getByRole("status")).toHaveText(
      "The note changed on disk — nothing was overwritten.",
    );

    // Resolve: "Save draft onto latest" replaces the disk version with the
    // draft — the user has seen both side-by-side and the draft textarea stays
    // editable for manual merging, so this is an informed overwrite, not a
    // silent one. The guarantee under test is the 409 gate: the replacement
    // lands on v3's hash (no repeated conflict) and nothing was written until
    // the user chose.
    await page.getByRole("button", { name: "Save draft onto latest" }).click();
    await expect(page.getByRole("status")).toHaveText("Saved.");
    await expect(page.getByRole("heading", { name: "On disk" })).toHaveCount(0);

    const onDisk = await page.evaluate(async () => {
      const res = await fetch("/api/notes/concepts/portable-knowledge-layer.md", {
        headers: { "content-type": "application/json" },
      });
      if (!res.ok) throw new Error(`GET failed: ${res.status}`);
      return (await res.json()).body as string;
    });
    expect(onDisk).toContain("Plus an unrelated tweak");
  });
});
