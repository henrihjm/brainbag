import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NoteSummary } from "../lib/types";
import { SearchView } from "./SearchView";

const results: NoteSummary[] = [
  {
    path: "notes/rust-server.md",
    title: "The Rust Server",
    permalink: "the-rust-server",
    tags: [],
    mtime: 1,
    wordCount: 4,
    snippet: "serves the vault over localhost",
  },
];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Type a query and flush the debounce; fake timers need async advancement
 * so the promise chain inside the debounced effect settles. */
async function searchFor(query: string) {
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Search notes"), {
      target: { value: query },
    });
    await vi.advanceTimersByTimeAsync(250);
  });
}

describe("SearchView", () => {
  it("debounces queries to one call per settled keystroke burst", async () => {
    const search = vi.fn().mockResolvedValue({ query: "ru", results });
    render(<SearchView search={search} onOpen={vi.fn()} />);

    await act(async () => {
      fireEvent.change(screen.getByLabelText("Search notes"), {
        target: { value: "r" },
      });
      fireEvent.change(screen.getByLabelText("Search notes"), {
        target: { value: "ru" },
      });
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("ru");
    expect(screen.getByRole("list", { name: "Search results" })).toBeInTheDocument();
  });

  it("highlights query matches in titles and snippets", async () => {
    const search = vi.fn().mockResolvedValue({ query: "rust", results });
    render(<SearchView search={search} onOpen={vi.fn()} />);

    await searchFor("rust");

    const title = screen.getByText("Rust"); // highlighted segment in the title
    expect(title).toContainHTML("<mark");
  });

  it("opens a result on click", async () => {
    const search = vi.fn().mockResolvedValue({ query: "rust", results });
    const onOpen = vi.fn();
    render(<SearchView search={search} onOpen={onOpen} />);

    await searchFor("rust");
    // jsdom's accessible-name computation trims each text segment, so the
    // highlighted title's name has no spaces between segments — match loosely.
    fireEvent.click(screen.getByRole("button", { name: /The\s*Rust\s*Server/ }));
    expect(onOpen).toHaveBeenCalledWith("notes/rust-server.md");
  });

  it("shows an empty state when nothing matches", async () => {
    const search = vi.fn().mockResolvedValue({ query: "zzz", results: [] });
    render(<SearchView search={search} onOpen={vi.fn()} />);

    await searchFor("zzz");
    expect(screen.getByText(/No matches for/)).toBeInTheDocument();
  });

  it("shows an error when search fails", async () => {
    const search = vi.fn().mockRejectedValue(new Error("server offline"));
    render(<SearchView search={search} onOpen={vi.fn()} />);

    await searchFor("rust");
    expect(screen.getByRole("alert")).toHaveTextContent("server offline");
  });

  it("does not search for an empty query", async () => {
    const search = vi.fn();
    render(<SearchView search={search} onOpen={vi.fn()} />);
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Search notes"), {
        target: { value: "x" },
      });
      fireEvent.change(screen.getByLabelText("Search notes"), {
        target: { value: "" },
      });
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(search).not.toHaveBeenCalled();
  });
});
