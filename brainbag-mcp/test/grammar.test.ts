// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import {
  classifyLine,
  NoteParseError,
  parseNote,
  renderNote,
  slugifyPermalink,
  type BodyLine,
  type NoteLike,
} from "../src/grammar.js";

function renderLines(lines: BodyLine[]): string {
  return renderNote({
    frontmatter: { title: "T", permalink: "t", tags: [] },
    lines,
  });
}

describe("slugifyPermalink", () => {
  it("lowercases and dashes the spec example title", () => {
    expect(slugifyPermalink("Defer semantic recall to v2")).toBe(
      "defer-semantic-recall-to-v2",
    );
  });

  it("folds diacritics to ASCII", () => {
    expect(slugifyPermalink("Sääntö & päätös")).toBe("saanto-paatos");
  });

  it("collapses runs of non-alphanumerics and trims dashes", () => {
    expect(slugifyPermalink("  Hello,   World!! ")).toBe("hello-world");
  });

  it("falls back to 'note' when nothing survives", () => {
    expect(slugifyPermalink("!!!")).toBe("note");
  });
});

describe("renderNote — frontmatter", () => {
  it("renders the spec example byte-exactly", () => {
    const rendered = renderNote({
      frontmatter: {
        title: "Defer semantic recall to v2",
        type: "decision",
        permalink: "defer-semantic-recall-to-v2",
        tags: ["brainbag-mcp"],
      },
      lines: [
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
      ],
    });
    expect(rendered).toBe(
      [
        "---",
        "title: Defer semantic recall to v2",
        "type: decision",
        "permalink: defer-semantic-recall-to-v2",
        "tags: [brainbag-mcp]",
        "---",
        "",
        "- [decision] recall ships lexical-only (tf-idf + title boost) in v1; vector search waits until a real recall-quality complaint exists.",
        "- relates_to [[brainbag-mcp recall ranking]]",
        "",
      ].join("\n"),
    );
  });

  it("omits type and tags when absent", () => {
    const rendered = renderNote({
      frontmatter: { title: "T", permalink: "t", tags: [] },
      lines: [],
    });
    expect(rendered).toBe("---\ntitle: T\npermalink: t\n---\n");
  });

  it("quotes values that YAML would otherwise misread", () => {
    const rendered = renderNote({
      frontmatter: { title: "Use: sparingly", permalink: "t", tags: [] },
      lines: [],
    });
    expect(rendered).toContain('title: "Use: sparingly"');
  });

  it("renders extra frontmatter keys after the grammar keys", () => {
    const rendered = renderNote({
      frontmatter: { title: "T", permalink: "t", tags: [] },
      extraFrontmatter: { source: "claude-code" },
      lines: [],
    });
    expect(rendered).toBe(
      "---\ntitle: T\npermalink: t\nsource: claude-code\n---\n",
    );
  });

  it("rejects multi-line frontmatter values instead of corrupting them", () => {
    expect(() =>
      renderNote({
        frontmatter: { title: "line1\nline2", permalink: "t", tags: [] },
        lines: [],
      }),
    ).toThrow(/single-line/);
  });

  it("rejects unsupported extra frontmatter keys", () => {
    expect(() =>
      renderNote({
        frontmatter: { title: "T", permalink: "t", tags: [] },
        extraFrontmatter: { "bad key": 1 },
        lines: [],
      }),
    ).toThrow(/extra frontmatter key/);
  });
});

describe("renderNote — body lines", () => {
  it("renders observations, relations, and verbatim lines in order", () => {
    const lines: BodyLine[] = [
      { kind: "observation", category: "learning", text: "watchers lag writes #fs" },
      { kind: "other", text: "" },
      { kind: "other", text: "Prose stays verbatim." },
      { kind: "relation", relation: "relates_to", target: "Other note" },
    ];
    expect(renderLines(lines)).toBe(
      [
        "---",
        "title: T",
        "permalink: t",
        "---",
        "",
        "- [learning] watchers lag writes #fs",
        "",
        "Prose stays verbatim.",
        "- relates_to [[Other note]]",
        "",
      ].join("\n"),
    );
  });

  it("renders bare wikilinks for links_to", () => {
    expect(renderLines([{ kind: "relation", relation: "links_to", target: "X" }]))
      .toContain("- [[X]]");
  });

  it("quotes multi-word relations", () => {
    expect(
      renderLines([
        { kind: "relation", relation: "supersedes decision", target: "X" },
      ]),
    ).toContain('- "supersedes decision" [[X]]');
  });

  it("renders an observation with no text without a trailing space", () => {
    expect(renderLines([{ kind: "observation", category: "context", text: "" }]))
      .toContain("- [context]");
  });
});

const SPEC_NOTE = [
  "---",
  "title: Defer semantic recall to v2",
  "type: decision",
  "permalink: defer-semantic-recall-to-v2",
  "tags: [brainbag-mcp]",
  "---",
  "",
  "- [decision] recall ships lexical-only (tf-idf + title boost) in v1.",
  "- relates_to [[brainbag-mcp recall ranking]]",
  "",
].join("\n");

describe("classifyLine", () => {
  it("classifies observations, relations, bare links, and prose", () => {
    expect(classifyLine("- [decision] ships lexical-only")).toEqual({
      kind: "observation",
      category: "decision",
      text: "ships lexical-only",
    });
    expect(classifyLine("- relates_to [[Other note]]")).toEqual({
      kind: "relation",
      relation: "relates_to",
      target: "Other note",
    });
    expect(classifyLine('- "caused by" [[Root cause]]')).toEqual({
      kind: "relation",
      relation: "caused by",
      target: "Root cause",
    });
    expect(classifyLine("- [[Plain target]]")).toEqual({
      kind: "relation",
      relation: "links_to",
      target: "Plain target",
    });
    expect(classifyLine("## Heading")).toEqual({
      kind: "other",
      text: "## Heading",
    });
    expect(classifyLine("- [unclosed")).toEqual({
      kind: "other",
      text: "- [unclosed",
    });
  });
});

describe("parseNote", () => {
  it("parses the spec example's grammar elements", () => {
    const note = parseNote(SPEC_NOTE);
    expect(note.frontmatter).toEqual({
      title: "Defer semantic recall to v2",
      type: "decision",
      permalink: "defer-semantic-recall-to-v2",
      tags: ["brainbag-mcp"],
    });
    expect(note.lines).toEqual([
      {
        kind: "observation",
        category: "decision",
        text: "recall ships lexical-only (tf-idf + title boost) in v1.",
      },
      {
        kind: "relation",
        relation: "relates_to",
        target: "brainbag-mcp recall ranking",
      },
    ]);
  });

  it("treats a missing frontmatter block as empty defaults, body verbatim", () => {
    const note = parseNote("# Just prose\n\n- [[someone else's note]]\n");
    expect(note.frontmatter).toEqual({ title: "", permalink: "", tags: [] });
    expect(note.extraFrontmatter).toBeUndefined();
    expect(note.lines).toEqual([
      { kind: "other", text: "# Just prose" },
      { kind: "other", text: "" },
      { kind: "relation", relation: "links_to", target: "someone else's note" },
    ]);
  });

  it("preserves extra frontmatter keys for the round-trip", () => {
    const note = parseNote(
      "---\ntitle: T\npermalink: t\nsource: claude-code\n---\nbody",
    );
    expect(note.extraFrontmatter).toEqual({ source: "claude-code" });
    expect(note.lines).toEqual([{ kind: "other", text: "body" }]);
  });

  it("rejects malformed YAML frontmatter instead of guessing", () => {
    expect(() => parseNote("---\n: : :\n---\n")).toThrow(NoteParseError);
  });
});

describe("round-trip: render → parse", () => {
  it("recovers every grammar element of a full note", () => {
    const original: NoteLike = {
      frontmatter: {
        title: "Store model",
        type: "decision",
        permalink: "store-model",
        tags: ["brainbag", "store"],
      },
      extraFrontmatter: { source: "test" },
      lines: [
        { kind: "observation", category: "decision", text: "hybrid store" },
        { kind: "other", text: "" },
        { kind: "other", text: "Free prose survives untouched." },
        { kind: "relation", relation: "relates_to", target: "Hybrid" },
        { kind: "relation", relation: "links_to", target: "Bare" },
        {
          kind: "relation",
          relation: "caused by",
          target: "Root cause",
        },
      ],
    };
    const parsed = parseNote(renderNote(original));
    expect(parsed.frontmatter).toEqual(original.frontmatter);
    expect(parsed.extraFrontmatter).toEqual(original.extraFrontmatter);
    expect(parsed.lines).toEqual(original.lines);
  });

  it("re-renders the spec example byte-stably", () => {
    expect(renderNote(parseNote(SPEC_NOTE))).toBe(SPEC_NOTE);
  });
});
