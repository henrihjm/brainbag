import { describe, expect, it } from "vitest";
import { knownFieldsEqual, parseFrontmatter, renderFrontmatter, splitFrontmatter } from "./frontmatter";
import { StoreError } from "./errors";

describe("splitFrontmatter", () => {
  it("splits frontmatter from body", () => {
    const raw = "---\ntitle: Test\n---\n\nBody line.\n";
    const split = splitFrontmatter(raw);
    expect(split.frontmatterRaw).toBe("title: Test\n");
    expect(split.body).toBe("\nBody line.\n");
  });

  it("tolerates leading whitespace before the opening fence", () => {
    const raw = "  ---\ntitle: Test\n---\nBody\n";
    const split = splitFrontmatter(raw);
    expect(split.frontmatterRaw).toBe("title: Test\n");
  });

  it("returns a whole file as body when there are no fences", () => {
    const raw = "# Just markdown\n";
    const split = splitFrontmatter(raw);
    expect(split.frontmatterRaw).toBeNull();
    expect(split.body).toBe(raw);
  });

  it("throws PARSE_ERROR when the frontmatter fence is never closed", () => {
    const raw = "---\ntitle: Test\nno closing fence\n";
    expect(() => splitFrontmatter(raw)).toThrowError(StoreError);
    try {
      splitFrontmatter(raw);
    } catch (e) {
      expect((e as StoreError).code).toBe("PARSE_ERROR");
    }
  });

  it("keeps CRLF line endings intact", () => {
    const raw = "---\r\ntitle: Test\r\n---\r\n\r\nBody\r\n";
    const split = splitFrontmatter(raw);
    expect(split.frontmatterRaw).toBe("title: Test\r\n");
    expect(split.body).toBe("\r\nBody\r\n");
  });
});

describe("parseFrontmatter", () => {
  it("parses the known keys", () => {
    const fm = parseFrontmatter(
      "title: Security Requirements\ntype: requirement\ntags:\n  - security\n  - hardening\npermalink: security-requirements\n",
    );
    expect(fm.title).toBe("Security Requirements");
    expect(fm.type).toBe("requirement");
    expect(fm.tags).toEqual(["security", "hardening"]);
    expect(fm.permalink).toBe("security-requirements");
  });

  it("keeps unknown keys as raw text byte-for-byte", () => {
    const yaml = "title: About Me\nx-generator: claude-code\npinned: true\nx-custom:   spaced  \n";
    const fm = parseFrontmatter(yaml);
    expect(fm.unknown.map((u) => u.raw)).toEqual([
      "x-generator: claude-code\n",
      "pinned: true\n",
      "x-custom:   spaced  \n",
    ]);
    expect(fm.unknown.map((u) => u.key)).toEqual(["x-generator", "pinned", "x-custom"]);
  });

  it("treats a scalar tag list as a single tag", () => {
    const fm = parseFrontmatter("title: T\ntags: security\n");
    expect(fm.tags).toEqual(["security"]);
  });

  it("throws PARSE_ERROR on malformed YAML", () => {
    // Unclosed flow sequence — the deliberately broken fixture's shape.
    expect(() => parseFrontmatter("title: Broken\ntags: [security\n")).toThrowError(StoreError);
  });

  it("returns a null title when the key is absent (store falls back to the filename)", () => {
    expect(parseFrontmatter("type: note\n").title).toBeNull();
  });
});

describe("renderFrontmatter", () => {
  it("renders canonical YAML with block-style tags", () => {
    const out = renderFrontmatter({
      title: "Test",
      type: "note",
      tags: ["a", "b"],
      permalink: "test",
      unknown: [],
    });
    expect(out).toBe("title: Test\ntype: note\ntags:\n  - a\n  - b\npermalink: test\n");
  });

  it("omits the permalink key when null", () => {
    const out = renderFrontmatter({ title: "Test", type: "note", tags: [], permalink: null, unknown: [] });
    expect(out).toBe("title: Test\ntype: note\ntags: []\n");
    expect(out).not.toContain("permalink");
  });

  it("appends unknown key raw text verbatim after the known keys", () => {
    const out = renderFrontmatter({
      title: "Test",
      type: "note",
      tags: [],
      permalink: null,
      unknown: [{ key: "x-keep", raw: "x-keep:   weird   formatting\n" }],
    });
    expect(out).toContain("x-keep:   weird   formatting\n");
    expect(out.indexOf("x-keep")).toBeGreaterThan(out.indexOf("title:"));
  });
});

describe("knownFieldsEqual", () => {
  const base = {
    title: "T",
    type: "note",
    tags: ["x"],
    permalink: "t",
    unknown: [{ key: "u", raw: "u: 1\n" }],
  };

  it("ignores unknown keys", () => {
    const other = { ...base, unknown: [] };
    expect(knownFieldsEqual(base, other)).toBe(true);
  });

  it("detects title, type, tag and permalink changes", () => {
    expect(knownFieldsEqual(base, { ...base, title: "Other" })).toBe(false);
    expect(knownFieldsEqual(base, { ...base, type: "project" })).toBe(false);
    expect(knownFieldsEqual(base, { ...base, tags: [] })).toBe(false);
    expect(knownFieldsEqual(base, { ...base, permalink: "other" })).toBe(false);
  });
});
