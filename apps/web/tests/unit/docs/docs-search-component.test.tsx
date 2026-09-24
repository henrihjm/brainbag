/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { DocsSearch } from "@/components/docs-search";
import { buildDocsIndex } from "@/lib/docs-index";

import { FIXTURE_DOCS, makeDocsTree } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fixtureEntries() {
  return buildDocsIndex(makeDocsTree(FIXTURE_DOCS)).entries;
}

function stubFetchIndex(payload: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
}

describe("DocsSearch", () => {
  it("shows the page list while the index loads", () => {
    // A never-resolving fetch simulates a slow index without timers.
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));

    render(<DocsSearch entries={fixtureEntries()} />);

    expect(screen.getByLabelText("Search the docs")).toBeDefined();
    expect(screen.getByLabelText("Documentation pages")).toBeDefined();
  });

  it("returns results for a seeded query once the index is ready", async () => {
    stubFetchIndex(fixtureEntries());
    render(<DocsSearch entries={fixtureEntries()} />);

    const input = screen.getByLabelText("Search the docs") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "permalinks" } });

    await waitFor(() => {
      expect(screen.getAllByText("The store").length).toBeGreaterThan(0);
    });
    // Results replace the page list while active.
    expect(screen.queryByLabelText("Documentation pages")).toBeNull();
  });

  it("shows the no-matches state and restores the page list", async () => {
    stubFetchIndex(fixtureEntries());
    render(<DocsSearch entries={fixtureEntries()} />);

    const input = screen.getByLabelText("Search the docs");
    fireEvent.change(input, { target: { value: "zzzqqqxyzzy" } });

    await waitFor(() => {
      expect(screen.getAllByRole("status")[0]?.textContent).toContain("No matches");
    });
    expect(screen.getByLabelText("Documentation pages")).toBeDefined();
  });

  it("falls back to the page list when the index fails to load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    render(<DocsSearch entries={fixtureEntries()} />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Search is unavailable right now",
      );
    });
    // Never a blank screen: the page list remains browsable.
    expect(screen.getByLabelText("Documentation pages")).toBeDefined();

    // Typing after failure must not crash and must not fabricate results:
    // "The store" may only appear as the page-list entry, not as a search hit.
    fireEvent.change(screen.getByLabelText("Search the docs"), {
      target: { value: "store" },
    });
    expect(screen.getAllByText("The store")).toHaveLength(1);
  });
});
