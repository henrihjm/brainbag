// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseNote, renderNote } from "../src/grammar.js";
import { listNotes, readNote } from "../src/store.js";

/** The committed fixture store doubles as the conformance corpus. */
const FIXTURE_STORE = fileURLToPath(
  new URL("../fixtures/store", import.meta.url),
);

function readFixtureText(relPath: string): Promise<string> {
  return readFile(path.join(FIXTURE_STORE, relPath), "utf8");
}

describe("fixture store", () => {
  it("contains exactly the committed notes", async () => {
    expect(await listNotes(FIXTURE_STORE)).toEqual([
      "brainbag-mcp-recall-ranking.md",
      "defer-semantic-recall-to-v2.md",
      "session-brief-convention.md",
    ]);
  });

  it("parses the spec example note's grammar elements", async () => {
    const stored = await readNote(
      FIXTURE_STORE,
      "defer-semantic-recall-to-v2.md",
    );
    expect(stored).not.toBeNull();
    expect(stored?.note.frontmatter).toEqual({
      title: "Defer semantic recall to v2",
      type: "decision",
      permalink: "defer-semantic-recall-to-v2",
      tags: ["brainbag-mcp"],
    });
    expect(stored?.note.lines).toEqual([
      {
        kind: "observation",
        category: "decision",
        text: "recall ships lexical-only (tf-idf + title boost) in v1; vector search waits until a real recall-quality complaint exists.",
      },
      {
        kind: "relation",
        relation: "relates_to",
        target: "brainbag-mcp recall ranking",
      },
    ]);
  });

  it("preserves verbatim lines inside a mixed note", async () => {
    const stored = await readNote(
      FIXTURE_STORE,
      "brainbag-mcp-recall-ranking.md",
    );
    const kinds = stored?.note.lines.map((line) => line.kind);
    expect(kinds).toEqual(["observation", "other", "other", "relation"]);
    const bare = stored?.note.lines[3];
    expect(bare).toEqual({
      kind: "relation",
      relation: "links_to",
      target: "Defer semantic recall to v2",
    });
  });

  it("keeps extra frontmatter keys and quoted relations", async () => {
    const stored = await readNote(FIXTURE_STORE, "session-brief-convention.md");
    expect(stored?.note.frontmatter.tags).toEqual([]);
    expect(stored?.note.frontmatter.type).toBe("preference");
    expect(stored?.note.extraFrontmatter).toEqual({ source: "fixture" });
    expect(stored?.note.lines[1]).toEqual({
      kind: "relation",
      relation: "caused by",
      target: "brainbag-mcp recall ranking",
    });
  });

  it("re-renders every fixture byte-identically (fixtures are canonical)", async () => {
    for (const relPath of await listNotes(FIXTURE_STORE)) {
      const text = await readFixtureText(relPath);
      expect(renderNote(parseNote(text))).toBe(text);
    }
  });
});
