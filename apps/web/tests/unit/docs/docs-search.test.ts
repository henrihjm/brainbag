import { describe, expect, it } from "vitest";
import type MiniSearch from "minisearch";

import {
  createDocsSearch,
  deriveView,
  groupDocsPages,
  searchDocs,
  type SearchableDoc,
} from "@/lib/docs-search";
import { buildDocsIndex } from "@/lib/docs-index";

import { FIXTURE_DOCS, makeDocsTree } from "./helpers";

function seededIndex(): MiniSearch<SearchableDoc> {
  const { entries } = buildDocsIndex(makeDocsTree(FIXTURE_DOCS));
  return createDocsSearch(entries);
}

describe("createDocsSearch + searchDocs", () => {
  it("finds the right page for seeded body queries", () => {
    const index = seededIndex();

    const permalink = searchDocs(index, "permalinks");
    expect(permalink.length).toBeGreaterThan(0);
    expect(permalink[0]).toMatchObject({ url: "/docs/concepts/the-store" });

    const prerelease = searchDocs(index, "prerelease");
    expect(prerelease.map((r) => r.url)).toContain("/docs/reference/install");
  });

  it("boosts title matches over body mentions", () => {
    const index = seededIndex();
    const store = searchDocs(index, "store");
    expect(store[0]).toMatchObject({ url: "/docs/concepts/the-store", title: "The store" });
  });

  it("matches by prefix", () => {
    const index = seededIndex();
    expect(searchDocs(index, "perm").map((r) => r.url)).toContain("/docs/concepts/the-store");
  });

  it("returns nothing for unrelated queries and respects the limit", () => {
    const index = seededIndex();
    expect(searchDocs(index, "zzzqqqxyzzy")).toEqual([]);
    expect(searchDocs(index, "the store install docs", 1)).toHaveLength(1);
  });
});

describe("deriveView", () => {
  const results = [{ id: "/docs", title: "Docs", url: "/docs" }];

  it("idle: empty query wins over everything", () => {
    expect(deriveView({ status: "ready", query: "", results })).toEqual({
      phase: "idle",
      results: [],
    });
    expect(deriveView({ status: "loading", query: "  ", results })).toEqual({
      phase: "idle",
      results: [],
    });
  });

  it("querying: non-empty query while the index loads", () => {
    expect(deriveView({ status: "loading", query: "store", results: [] })).toEqual({
      phase: "querying",
      results: [],
    });
  });

  it("results: ready index with a query", () => {
    expect(deriveView({ status: "ready", query: "store", results })).toEqual({
      phase: "results",
      results,
    });
  });

  it("failed: index failure beats any query", () => {
    expect(deriveView({ status: "failed", query: "store", results })).toEqual({
      phase: "failed",
      results: [],
    });
  });
});

describe("groupDocsPages", () => {
  it("groups entries into pillar groups in stable order", () => {
    const { entries } = buildDocsIndex(makeDocsTree(FIXTURE_DOCS));
    const groups = groupDocsPages(entries);
    expect(groups.map((g) => g.pillar)).toEqual([
      "overview",
      "reference",
      "concepts",
      "tutorials",
    ]);
    expect(groups.map((g) => g.label)).toEqual([
      "Overview",
      "Reference",
      "Concepts",
      "Tutorials",
    ]);

    const reference = groups.find((g) => g.pillar === "reference");
    expect(reference?.pages.map((p) => p.url)).toEqual([
      "/docs/reference/basic-memory-cli",
      "/docs/reference/install",
    ]);
  });

  it("appends unknown pillars after the known ones", () => {
    const groups = groupDocsPages([
      { id: "/docs/zeta/x", title: "Zeta", headings: [], body: "", url: "/docs/zeta/x" },
      { id: "/docs", title: "Docs", headings: [], body: "", url: "/docs" },
    ]);
    expect(groups.map((g) => g.pillar)).toEqual(["overview", "zeta"]);
    expect(groups[1].label).toBe("Zeta");
  });
});
