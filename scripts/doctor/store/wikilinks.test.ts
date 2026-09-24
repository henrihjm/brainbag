// @vitest-environment node
// store/wikilinks.ts — extraction and the documented resolution order,
// exercised in both directions: precedence must hold whichever way a
// colliding note declares its identity (permalink beats title beats path
// beats stem), with case-insensitive and _/-equivalent matching.

import { describe, expect, it } from "vitest";
import { buildLinkIndex, extractWikilinks, resolveWikilink } from "./wikilinks.ts";
import type { FrontMatter, StoreNote } from "./notes.ts";

/** A minimal StoreNote as the loader would produce it, front matter pre-parsed. */
function noteAt(relPath: string, fields: Record<string, string> = {}): StoreNote {
  const entries = new Map(Object.entries(fields));
  const frontMatter: FrontMatter = {
    startLine: 1,
    endLine: 1 + Object.keys(fields).length + 1,
    fields: entries,
    fieldLines: new Map(Object.keys(fields).map((key, index) => [key, index + 2])),
  };
  const stem = (relPath.split("/").pop() ?? relPath).replace(/\.md$/, "");
  return {
    relPath,
    displayPath: `~/basic-memory/${relPath}`,
    absPath: `/fixture/basic-memory/${relPath}`,
    stem,
    lines: [],
    frontMatter,
  };
}

describe("extractWikilinks", () => {
  it("finds plain links with their 1-based line numbers", () => {
    const links = extractWikilinks(["first [[Alpha]]", "second [[Beta]]"]);
    expect(links.map((l) => [l.line, l.target])).toEqual([
      [1, "Alpha"],
      [2, "Beta"],
    ]);
  });

  it("ignores aliases, headings, and embed markers in the target", () => {
    const links = extractWikilinks(["[[Alpha|display]] [[Beta#Section]] ![[Gamma]]"]);
    expect(links.map((l) => l.target)).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("extracts every distinct target per line and dedupes repeats on one line", () => {
    // Per-(line, target) dedupe: one occurrence per line per target — the
    // same target on a later line is a separate occurrence.
    const oneLine = extractWikilinks(["see [[Alpha]] then [[Beta]] then [[Alpha]]"]);
    expect(oneLine.map((l) => l.target)).toEqual(["Alpha", "Beta"]);
    const twoLines = extractWikilinks(["[[Alpha]] here", "and [[Alpha]] there"]);
    expect(twoLines.map((l) => [l.line, l.target])).toEqual([
      [1, "Alpha"],
      [2, "Alpha"],
    ]);
  });

  it("ignores empty and anchor-only brackets", () => {
    const links = extractWikilinks(["[[]] [[#section]] [[ ]] [[Alpha]]"]);
    expect(links.map((l) => l.target)).toEqual(["Alpha"]);
  });
});

describe("resolveWikilink — documented order: permalink, title, path, stem", () => {
  it("resolves by permalink when it collides with another note's title", () => {
    // A holds the permalink "alpha"; B holds the title "Alpha". The link
    // must reach A: if title were consulted first, B would win.
    const index = buildLinkIndex([noteAt("a.md", { title: "A", permalink: "alpha" }), noteAt("b.md", { title: "Alpha" })]);
    const resolved = resolveWikilink("Alpha", index);
    expect(resolved?.identity.note.relPath).toBe("a.md");
    expect(resolved?.stage).toBe("permalink");
  });

  it("resolves by title when it collides with another note's path", () => {
    // A has the title "Alpha"; B is the file Alpha.md (titled "Beta", so its
    // derived permalink stays out of the way). Title must win over path.
    const index = buildLinkIndex([noteAt("a.md", { title: "Alpha", permalink: "a-perm" }), noteAt("Alpha.md", { title: "Beta" })]);
    const resolved = resolveWikilink("alpha", index);
    expect(resolved?.identity.note.relPath).toBe("a.md");
    expect(resolved?.stage).toBe("title");
    // And the reverse direction: the .md-suffixed spelling of the same name
    // reaches B at the path stage while A still stands by at title.
    const viaPath = resolveWikilink("Alpha.md", index);
    expect(viaPath?.identity.note.relPath).toBe("Alpha.md");
    expect(viaPath?.stage).toBe("path");
  });

  it("resolves by path before falling back to the stem", () => {
    // B is reachable at path notes/dual AND by stem; C only by stem. A
    // stem-first resolver could hand back B or C — path must pick B.
    const index = buildLinkIndex([noteAt("notes/dual.md", { title: "B One" }), noteAt("dual.md", { title: "C Two" })]);
    const byPath = resolveWikilink("notes/dual", index);
    expect(byPath?.identity.note.relPath).toBe("notes/dual.md");
    expect(byPath?.stage).toBe("path");
  });

  it("prefers the path match over an equal stem match in the other direction", () => {
    // [[dual]] hits C at the path stage while B stands by with the same
    // stem — proving path is consulted before stem. Both notes declare
    // titles away from their stems so the derived-permalink stage (kebab of
    // title) cannot shadow either.
    const index = buildLinkIndex([noteAt("notes/dual.md", { title: "B One" }), noteAt("dual.md", { title: "C Two" })]);
    const resolved = resolveWikilink("dual", index);
    expect(resolved?.identity.note.relPath).toBe("dual.md");
    expect(resolved?.stage).toBe("path");
  });

  it("falls back to the stem when nothing earlier matches", () => {
    const index = buildLinkIndex([noteAt("deep/alpha.md", { title: "Something Else" })]);
    const resolved = resolveWikilink("alpha", index);
    expect(resolved?.identity.note.relPath).toBe("deep/alpha.md");
    expect(resolved?.stage).toBe("stem");
  });

  it("matches case-insensitively at every stage", () => {
    const permalinks = buildLinkIndex([noteAt("p.md", { title: "P", permalink: "auth-flow" })]);
    const titles = buildLinkIndex([noteAt("t.md", { title: "Gamma Function" })]);
    // Declared away from the stem so only the stem stage can answer.
    const stems = buildLinkIndex([noteAt("Deep/Stem_Note.md", { title: "Unrelated", permalink: "unrelated-perm" })]);
    expect(resolveWikilink("Auth-Flow", permalinks)?.stage).toBe("permalink");
    expect(resolveWikilink("GAMMA function", titles)?.stage).toBe("title");
    expect(resolveWikilink("stem_note", stems)?.stage).toBe("stem");
  });

  it("treats underscores and hyphens as equivalent in both directions", () => {
    const declared = buildLinkIndex([noteAt("a.md", { title: "A", permalink: "my_key" })]);
    // Declared away from the stem so only the stem stage can answer.
    // Nested, so the path key ("deep/my-note") and the stem ("my-note")
    // differ — a root-level file cannot isolate the stem stage.
    const fileStem = buildLinkIndex([noteAt("deep/my_note.md", { title: "Unrelated", permalink: "unrelated" })]);
    expect(resolveWikilink("my-key", declared)?.stage).toBe("permalink");
    expect(resolveWikilink("my-note", fileStem)?.stage).toBe("stem");
  });

  it("strips a .md suffix from the link target", () => {
    // "[[alpha.md]]" normalizes to the note's path key (relPath without the
    // extension) — it resolves at the path stage.
    const index = buildLinkIndex([noteAt("alpha.md")]);
    expect(resolveWikilink("alpha.md", index)?.stage).toBe("path");
  });

  it("resolves to nothing for unknown targets", () => {
    const index = buildLinkIndex([noteAt("alpha.md", { title: "Alpha" })]);
    expect(resolveWikilink("ghost", index)).toBeNull();
  });
});
