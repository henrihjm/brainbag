import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Home from "./page";

// The dashboard talks to the Rust server; in unit tests the API is mocked so
// the page renders its ready state without a network.
vi.mock("../lib/api", () => {
  const note = {
    path: "notes/first.md",
    title: "First note",
    permalink: "first-note",
    tags: [],
    mtime: 1_700_000_000_000,
    wordCount: 3,
    snippet: "a first note",
  };
  return {
    api: {
      listNotes: vi.fn().mockResolvedValue({ notes: [note] }),
      getNote: vi.fn(),
      saveNote: vi.fn(),
      captureNote: vi.fn(),
      search: vi.fn().mockResolvedValue({ query: "", results: [] }),
      getGraph: vi.fn(),
      getTimeline: vi.fn(),
      getHealth: vi.fn(),
      exchangeSession: vi.fn(),
    },
    isApiError: vi.fn(() => false),
    errorMessage: vi.fn((error: unknown) => String(error)),
  };
});

describe("Home", () => {
  it("renders the dashboard shell with the fixture note", async () => {
    render(<Home />);
    expect(await screen.findByRole("navigation", { name: "Sections" })).toBeInTheDocument();
    expect(await screen.findByText("First note")).toBeInTheDocument();
  });
});
