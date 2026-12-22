// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The install contract, byte-pinned here independently of the component so
// drift fails loudly: clone-then-run, exactly what install.sh fulfills today.
const INSTALL_CMD =
  "git clone https://github.com/henrihjm/brainbag.git && cd brainbag && ./install.sh";

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? htmlFiles(join(dir, entry.name))
      : entry.name.endsWith(".html")
        ? [join(dir, entry.name)]
        : [],
  );
}

const distDir = join(process.cwd(), "dist");
const pages = htmlFiles(distDir).map((path) => ({ path, html: readFileSync(path, "utf8") }));
// The pitch page is the ROOT index — dist/docs/index.html also ends with
// "index.html", so a suffix match picks the wrong page.
const pitch = pages.find((page) => page.path === join(distDir, "index.html"));
if (!pitch) {
  throw new Error("dist/index.html not found — the globalSetup build failed or dist was removed");
}

// Astro escapes `&` as `&amp;` in text and attributes; the install command's
// `&&` is the only entity our copy produces, so decode for the byte-compare.
const decoded = (html: string): string => html.replaceAll("&amp;", "&");

describe("pitch page", () => {
  it("prints the install command byte-identically", () => {
    expect(decoded(pitch.html)).toContain(INSTALL_CMD);
  });

  it("ships the README's comparison table: 5 columns, 7 data rows", () => {
    const html = pitch.html;
    expect(html.match(/<th\b/g)?.length).toBe(5);
    expect(html.match(/<tr\b/g)?.length).toBe(8); // header row + 7 data rows
    for (const header of ["Tool", "Wiring", "Capture", "Recall", "Day one?"]) {
      expect(html).toContain(header);
    }
    expect(html).toContain("You (no AI)");
    expect(html).toContain("Yes, via cloud");
    expect(html).toContain("gets nothing, silently");
  });
});

describe("demo animation", () => {
  it("ships the capture → store → recall beats as static final-state text", () => {
    for (const beat of [
      "Capture — Claude Code",
      "remember: I prefer tRPC over REST for the API layer.",
      "✓ wrote ~/basic-memory/api-preferences.md",
      "Store — ~/basic-memory",
      "api-preferences.md",
      "title: API preferences",
      "- [preference] tRPC over REST for the API layer",
      "- relates_to [[about-me]]",
      "Recall — Cursor",
      "what do you know about my API preferences?",
      "→ found api-preferences.md: tRPC over REST for the API layer.",
    ]) {
      expect(pitch.html, beat).toContain(beat);
    }
  });

  it("defaults to the readable final frame and gates motion behind the media query", () => {
    // The script may only start the loop when the media query allows motion;
    // the static markup it replaces must carry the complete story.
    expect(pitch.html).toContain("prefers-reduced-motion: no-preference");
    // No beat may start hidden (no `hidden` attribute): the no-JS and
    // reduced-motion frame is the built HTML itself, un-hidden.
    const beatTags = pitch.html.match(/<[a-z]+[^>]*data-beat="[^"]*"[^>]*>/g) ?? [];
    expect(beatTags.length).toBeGreaterThanOrEqual(4);
    for (const tag of beatTags) {
      expect(tag).not.toMatch(/\shidden(\s|=|>|$)/);
    }
  });
});

describe("built site", () => {
  it("never names the old product", () => {
    for (const page of pages) {
      // Visible text only, as a standalone word: "ChatGPT" legitimately
      // contains "PT"; the criterion is the old product name "PT".
      const visible = page.html.replace(/<[^>]*>/g, " ");
      expect(visible, relative(distDir, page.path)).not.toMatch(/\bPT\b/);
    }
  });

  it("never hardcodes a version pin", () => {
    for (const page of pages) {
      expect(page.html, relative(distDir, page.path)).not.toMatch(/\d+\.\d+\.\d+/);
    }
  });
});
