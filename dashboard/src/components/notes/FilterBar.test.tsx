import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FilterBar } from "./FilterBar";
import { deriveFacets } from "@/lib/ui/facets";
import { makeEntity } from "@/test/helpers";

const facets = deriveFacets([
  makeEntity({ path: "projects/a.md", folder: "projects", type: "project", tags: ["security"] }),
  makeEntity({ path: "notes/b.md", folder: "notes", type: "person", tags: ["security", "auth"] }),
]);

describe("FilterBar", () => {
  it("links unfiltered state and shows facet counts", () => {
    render(<FilterBar facets={facets} current={{}} total={9} />);
    expect(screen.getByRole("link", { name: "All (9)" })).toHaveAttribute("href", "/notes");
    expect(screen.getByRole("link", { name: "projects (1)" })).toHaveAttribute("href", "/notes?folder=projects");
    expect(screen.getByRole("link", { name: "person (1)" })).toHaveAttribute("href", "/notes?type=person");
  });

  it("merges current filters and toggles the active one off", () => {
    render(<FilterBar facets={facets} current={{ folder: "projects", type: "project" }} total={9} />);
    // Clicking a type keeps the folder filter…
    const typeLink = screen.getByRole("link", { name: "person (1)" });
    expect(typeLink.getAttribute("href")).toContain("folder=projects");
    // …and the active type link clears only itself.
    expect(screen.getByRole("link", { name: "All" })).toHaveAttribute("href", "/notes?folder=projects");
  });

  it("marks the active tag chip", () => {
    render(<FilterBar facets={facets} current={{ tag: "security" }} total={9} />);
    const activeChip = screen.getAllByText("#security")[0].closest("a");
    expect(activeChip).toHaveAttribute("aria-current", "true");
    expect(activeChip).toHaveAttribute("href", "/notes"); // clicking the active tag clears it
  });
});
