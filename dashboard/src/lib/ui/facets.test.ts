import { describe, expect, it } from "vitest";
import { deriveFacets, findOrphanPaths } from "./facets";
import { makeEntity } from "@/test/helpers";
import type { GraphData } from "@/lib/store";

describe("deriveFacets", () => {
  it("tallies folders, types and tags with counts, sorted by count then value", () => {
    const entities = [
      makeEntity({ path: "projects/a.md", folder: "projects", type: "project", tags: ["security", "auth"] }),
      makeEntity({ path: "projects/b.md", folder: "projects", type: "decision", tags: ["security"] }),
      makeEntity({ path: "notes/c.md", folder: "notes", type: "person", tags: [] }),
    ];
    const facets = deriveFacets(entities);
    expect(facets.folders).toEqual([
      { value: "projects", count: 2 },
      { value: "notes", count: 1 },
    ]);
    expect(facets.types).toEqual([
      { value: "decision", count: 1 },
      { value: "person", count: 1 },
      { value: "project", count: 1 },
    ]);
    expect(facets.tags).toEqual([
      { value: "security", count: 2 },
      { value: "auth", count: 1 },
    ]);
  });
});

describe("findOrphanPaths", () => {
  it("returns nodes with no incoming or outgoing edges", () => {
    const graph: GraphData = {
      nodes: [
        { path: "a.md", title: "A", type: "note" },
        { path: "b.md", title: "B", type: "note" },
        { path: "orphan.md", title: "Orphan", type: "note" },
      ],
      edges: [
        { source: "a.md", predicate: "links", target: "b.md", targetLabel: "B" },
        { source: "b.md", predicate: "dangles", target: null, targetLabel: "Missing" },
      ],
    };
    expect(findOrphanPaths(graph)).toEqual(["orphan.md"]);
  });

  it("counts a note with only dangling outgoing relations as connected (not orphaned)", () => {
    const graph: GraphData = {
      nodes: [
        { path: "a.md", title: "A", type: "note" },
        { path: "orphan.md", title: "Orphan", type: "note" },
      ],
      edges: [{ source: "a.md", predicate: "dangles", target: null, targetLabel: "Missing" }],
    };
    expect(findOrphanPaths(graph)).toEqual(["orphan.md"]);
  });
});
