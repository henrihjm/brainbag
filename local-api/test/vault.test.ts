// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeNote } from "../src/composer.js";
import { extractSourceUrl, Vault } from "../src/vault.js";

let vaultDir: string;

beforeAll(async () => {
  vaultDir = await fs.mkdtemp(path.join(os.tmpdir(), "brainbag-vault-"));
});

afterAll(async () => {
  await fs.rm(vaultDir, { recursive: true, force: true });
});

describe("Vault.atomicWrite", () => {
  it("writes the file content and leaves no temp files behind", async () => {
    const vault = new Vault(vaultDir);
    await vault.atomicWrite("web/atomic.md", "---\ntitle: x\n---\n\nbody\n");
    const abs = vault.absPathFor("web/atomic.md");
    await expect(fs.readFile(abs, "utf8")).resolves.toBe("---\ntitle: x\n---\n\nbody\n");
    const dir = await fs.readdir(path.dirname(abs));
    expect(dir.filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("replaces an existing file atomically", async () => {
    const vault = new Vault(vaultDir);
    await vault.atomicWrite("web/replace.md", "one\n");
    await vault.atomicWrite("web/replace.md", "two\n");
    await expect(fs.readFile(vault.absPathFor("web/replace.md"), "utf8")).resolves.toBe(
      "two\n",
    );
  });
});

describe("Vault.scanIndex", () => {
  it("indexes a composed note with frontmatter and provenance metadata", async () => {
    const vault = new Vault(vaultDir);
    const composed = composeNote(
      {
        kind: "selection",
        sourceUrl: "https://www.inkandswitch.com/local-first/",
        sourceTitle: "Local-first software",
        selectionText: "quoted passage",
        summary: "Summary text.",
      },
      new Date("2026-09-24T21:04:11Z"),
      () => false,
    );
    await vault.atomicWrite(composed.relPath, composed.content);

    const index = await vault.scanIndex();
    const note = index.byPermalink.get("web/local-first-software");
    expect(note).toBeDefined();
    expect(note?.title).toBe("Local-first software");
    expect(note?.domain).toBe("inkandswitch.com");
    expect(note?.sourceUrl).toBe("https://www.inkandswitch.com/local-first/");
    expect(note?.sourceHash).toBe(composed.sourceHash);
    expect(note?.createdIso).toBe("2026-09-24T21:04:11.000Z");
    expect(index.bySourceHash.get(composed.sourceHash)?.permalink).toBe(
      "web/local-first-software",
    );
  });

  it("derives permalink/title from the path for frontmatter-free notes", async () => {
    await fs.mkdir(path.join(vaultDir, "hand"), { recursive: true });
    await fs.writeFile(
      path.join(vaultDir, "hand", "Plain note.md"),
      "# Plain note\n\nBody text.\n",
      "utf8",
    );
    const index = await new Vault(vaultDir).scanIndex();
    // The path itself is the permalink key for frontmatter-free notes — no
    // invented slugs that could disagree with basic-memory's own derivation.
    const note = index.byPermalink.get("hand/Plain note");
    expect(note?.title).toBe("Plain note");
  });

  it("skips hidden and housekeeping directories", async () => {
    await fs.mkdir(path.join(vaultDir, ".obsidian"), { recursive: true });
    await fs.writeFile(path.join(vaultDir, ".obsidian", "hidden.md"), "# hidden", "utf8");
    const index = await new Vault(vaultDir).scanIndex();
    expect(index.byPermalink.has(".obsidian/hidden")).toBe(false);
  });

  it("picks up external edits on the next scan", async () => {
    const vault = new Vault(vaultDir);
    await vault.atomicWrite("web/editable.md", "---\ntitle: Before\n---\n\nbody\n");
    const before = await vault.scanIndex();
    expect(before.byPermalink.get("web/editable")?.title).toBe("Before");

    await new Promise((resolve) => setTimeout(resolve, 10));
    await fs.writeFile(
      vault.absPathFor("web/editable.md"),
      "---\ntitle: After\n---\n\nbody\n",
      "utf8",
    );
    const after = await vault.scanIndex();
    expect(after.byPermalink.get("web/editable")?.title).toBe("After");
  });
});

describe("extractSourceUrl", () => {
  it("reads the angle-wrapped provenance URL", () => {
    expect(
      extractSourceUrl("> Saved from [Title](<https://example.com/a_(b)>) on 2026-09-24.\n"),
    ).toBe("https://example.com/a_(b)");
  });

  it("falls back to a plain markdown link on the provenance line", () => {
    expect(extractSourceUrl("> Saved from [Title](https://example.com/x) on 2026-09-24.\n")).toBe(
      "https://example.com/x",
    );
  });

  it("returns undefined when there is no provenance", () => {
    expect(extractSourceUrl("# Hand note\n\nNo source.\n")).toBeUndefined();
  });
});
