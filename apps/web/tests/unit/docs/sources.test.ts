import { describe, expect, it } from "vitest";

import {
  docRelPathFromSlug,
  docSlugFromRelPath,
  docUrlForSlug,
  listDocSources,
  resolveDocsRoot,
} from "@/lib/docs/sources";

import { FIXTURE_DOCS, makeDocsTree } from "./helpers";

describe("docSlugFromRelPath", () => {
  it("maps the docs index to an empty slug", () => {
    expect(docSlugFromRelPath("index.md")).toEqual([]);
  });

  it("maps nested pages to slug segments", () => {
    expect(docSlugFromRelPath("reference/install.md")).toEqual(["reference", "install"]);
  });

  it("rejects non-markdown files", () => {
    expect(docSlugFromRelPath("reference/install.md.bak")).toBeNull();
    expect(docSlugFromRelPath("README.txt")).toBeNull();
  });

  it("rejects path traversal segments", () => {
    expect(docSlugFromRelPath("../secret.md")).toBeNull();
    expect(docSlugFromRelPath("reference/../secret.md")).toBeNull();
  });
});

describe("docUrlForSlug / docRelPathFromSlug", () => {
  it("renders the docs index as /docs", () => {
    expect(docUrlForSlug([])).toBe("/docs");
    expect(docUrlForSlug(["reference", "install"])).toBe("/docs/reference/install");
  });

  it("inverts slugs back to source paths", () => {
    expect(docRelPathFromSlug([])).toBe("index.md");
    expect(docRelPathFromSlug(["reference", "install"])).toBe("reference/install.md");
  });

  it("round-trips slugs through urls and back", () => {
    const cases: { slug: string[]; relPath: string }[] = [
      { slug: [], relPath: "index.md" },
      { slug: ["reference", "install"], relPath: "reference/install.md" },
      { slug: ["concepts", "the-store"], relPath: "concepts/the-store.md" },
    ];
    for (const { slug, relPath } of cases) {
      const url = docUrlForSlug(slug);
      const segments = url.replace(/^\/docs\/?/, "").split("/").filter(Boolean);
      expect(segments).toEqual(slug);
      expect(docRelPathFromSlug(segments)).toBe(relPath);
    }
  });
});

describe("listDocSources", () => {
  it("walks the tree, keeps .md only, and sorts deterministically", () => {
    const root = makeDocsTree(FIXTURE_DOCS);
    const sources = listDocSources(root);
    expect(sources.map((s) => s.relPath)).toEqual([
      "concepts/the-store.md",
      "index.md",
      "reference/basic-memory-cli.md",
      "reference/install.md",
      "tutorials/personal-5-minutes.md",
    ]);
  });
});

describe("resolveDocsRoot", () => {
  it("picks the candidate that contains index.md", () => {
    const root = makeDocsTree(FIXTURE_DOCS);
    expect(resolveDocsRoot([root, "/nonexistent"])).toBe(root);
  });

  it("returns null when no candidate has an index", () => {
    expect(resolveDocsRoot(["/nonexistent", "/also-missing"])).toBeNull();
  });
});
