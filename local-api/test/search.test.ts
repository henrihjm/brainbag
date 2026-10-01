// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import { searchNotes, scoreNote, snippetOf, tokenize } from "../src/search.js";
import type { VaultNote } from "../src/vault.js";

const NOW = Date.parse("2026-09-24T00:00:00Z");
const DAY = 86_400_000;

function noteFixture(overrides: Partial<VaultNote>): VaultNote {
  return {
    absPath: "/vault/web/fixture.md",
    relPath: "web/fixture.md",
    permalink: "web/fixture",
    title: "Fixture",
    createdIso: new Date(NOW).toISOString(),
    createdMs: NOW,
    tags: [],
    body: "",
    mtimeMs: NOW,
    ...overrides,
  };
}

describe("tokenize", () => {
  it("lowercases, strips punctuation, and folds accents", () => {
    expect(tokenize("Local-first Software! Étude")).toEqual([
      "local",
      "first",
      "software",
      "etude",
    ]);
  });
});

describe("scoreNote", () => {
  const tokens = tokenize("memory");

  it("weights a title hit above a permalink hit above a body hit", () => {
    const titleHit = scoreNote(noteFixture({ title: "Memory hierarchy" }), tokens);
    const permalinkHit = scoreNote(
      noteFixture({ title: "Nothing", permalink: "web/memory-hierarchy" }),
      tokens,
    );
    const bodyHit = scoreNote(noteFixture({ title: "Nothing", body: "memory" }), tokens);
    expect(titleHit).toBeGreaterThan(permalinkHit);
    expect(permalinkHit).toBeGreaterThan(bodyHit);
    expect(bodyHit).toBeGreaterThan(0);
  });

  it("caps body-hit contribution", () => {
    const repetitive = scoreNote(
      noteFixture({ body: Array.from({ length: 20 }, () => "memory").join(" ") }),
      tokens,
    );
    expect(repetitive).toBe(5);
  });

  it("returns 0 for empty tokens", () => {
    expect(scoreNote(noteFixture({ title: "memory" }), [])).toBe(0);
  });
});

describe("searchNotes", () => {
  const older = noteFixture({
    permalink: "web/older",
    title: "Memory notes",
    createdMs: NOW - 90 * DAY,
  });
  const newer = noteFixture({
    permalink: "web/newer",
    title: "Memory notes",
    createdMs: NOW - 1 * DAY,
  });
  const unrelated = noteFixture({
    permalink: "web/unrelated",
    title: "Unrelated",
    body: "nothing here",
  });

  it("ranks equal-token matches by recency", () => {
    const results = searchNotes([older, newer], "memory", 10, NOW);
    expect(results.map((r) => r.permalink)).toEqual(["web/newer", "web/older"]);
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });

  it("returns [] on a miss, not an error", () => {
    expect(searchNotes([older, newer], "zzzqqq", 10, NOW)).toEqual([]);
  });

  it("treats a punctuation-only query as a miss", () => {
    expect(searchNotes([older], "!!! ???", 10, NOW)).toEqual([]);
  });

  it("returns the recency list for an empty query", () => {
    const results = searchNotes([older, unrelated, newer], "", 10, NOW);
    expect(results.map((r) => r.permalink)).toEqual([
      "web/unrelated",
      "web/newer",
      "web/older",
    ]);
    expect(results[0]?.score).toBeUndefined();
  });

  it("is deterministic across runs", () => {
    const a = searchNotes([older, newer, unrelated], "memory", 10, NOW);
    const b = searchNotes([older, newer, unrelated], "memory", 10, NOW);
    expect(a).toEqual(b);
  });

  it("applies the limit", () => {
    expect(searchNotes([older, newer], "memory", 1, NOW)).toHaveLength(1);
  });
});

describe("snippetOf", () => {
  it("skips blockquotes and strips markdown markers", () => {
    const snippet = snippetOf(
      [
        "> Saved from [Some page](<https://example.com>) on 2026-09-24.",
        "",
        "## Summary",
        "",
        "- **Keeps** the authoritative copy on the device.",
      ].join("\n"),
    );
    expect(snippet).toBe("Summary Keeps the authoritative copy on the device.");
  });

  it("caps with an ellipsis", () => {
    const snippet = snippetOf(`word `.repeat(100), 20);
    expect(snippet.length).toBeLessThanOrEqual(21);
    expect(snippet.endsWith("\u2026")).toBe(true);
  });
});
