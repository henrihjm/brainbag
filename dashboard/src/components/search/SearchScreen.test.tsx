import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SearchScreen, SearchSnippet } from "./SearchScreen";
import { makeEntity } from "@/test/helpers";
import type { SearchResult } from "@/lib/store";

afterEach(() => {
  vi.restoreAllMocks();
});

function result(overrides: Partial<SearchResult> = {}): SearchResult {
  const snippet = "Admin console over the basic-memory store with file-first writes";
  const matchStart = snippet.indexOf("file-first");
  return {
    path: "projects/pt-dashboard.md",
    title: "PT Dashboard",
    type: "project",
    folder: "projects",
    updatedAt: "2026-09-24T10:05:00.000Z",
    snippet,
    matchStart,
    matchEnd: matchStart + "file-first".length,
    matchedIn: "content",
    ...overrides,
  };
}

describe("SearchSnippet", () => {
  it("highlights only the match span", () => {
    const snippet = "Admin console over the basic-memory store with file-first writes";
    const matchStart = snippet.indexOf("file-first");
    const { container } = render(
      <SearchSnippet result={result({ snippet, matchStart, matchEnd: matchStart + "file-first".length })} />,
    );
    const mark = container.querySelector("mark");
    expect(mark).not.toBeNull();
    expect(mark).toHaveTextContent("file-first");
  });

  it("renders without a mark when there is no match span (tag matches)", () => {
    const { container } = render(<SearchSnippet result={result({ matchStart: -1, matchEnd: 0 })} />);
    expect(container.querySelector("mark")).toBeNull();
  });
});

describe("SearchScreen", () => {
  it("searches as you type and renders highlighted results", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn((url: string) => {
      if (url.startsWith("/api/entities")) {
        return Promise.resolve(new Response(JSON.stringify({ entities: [makeEntity()] }), { status: 200 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ query: "file-first", results: [result()] }), { status: 200 }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SearchScreen />);
    await user.type(screen.getByRole("searchbox", { name: "Search query" }), "file-first");

    await waitFor(
      () => expect(screen.getByRole("link", { name: "PT Dashboard" })).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(screen.getByText(/results? for/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PT Dashboard" })).toHaveAttribute("href", "/notes/projects/pt-dashboard.md");
    expect(document.querySelector("mark")).toHaveTextContent("file-first");
    const called = fetchMock.mock.calls.map((call) => call[0] as string);
    expect(called.some((u) => u.includes("q=file-first"))).toBe(true);
  });

  it("shows the named no-results state with recovery", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.startsWith("/api/entities")) {
          return Promise.resolve(new Response(JSON.stringify({ entities: [makeEntity()] }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ query: "zzz", results: [] }), { status: 200 }));
      }),
    );

    render(<SearchScreen />);
    await user.type(screen.getByRole("searchbox", { name: "Search query" }), "zzz");

    await waitFor(
      () => expect(screen.getByText("Nothing matches “zzz”")).toBeInTheDocument(),
      { timeout: 3000 },
    );
  });

  it("shows an error state when the API fails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.startsWith("/api/entities")) {
          return Promise.resolve(new Response(JSON.stringify({ entities: [] }), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ error: "INTERNAL" }), { status: 500 }));
      }),
    );

    render(<SearchScreen />);
    await user.type(screen.getByRole("searchbox", { name: "Search query" }), "anything");

    await waitFor(
      () => expect(screen.getByText(/Search failed/)).toBeInTheDocument(),
      { timeout: 3000 },
    );
  });
});
