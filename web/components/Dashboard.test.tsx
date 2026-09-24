import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import Dashboard from "./Dashboard";

const listNotes = vi.fn();
const exchangeSession = vi.fn();

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return {
    ...actual, // keep the real ApiError/ConflictError classes
    api: {
      listNotes: (...args: unknown[]) => listNotes(...args),
      exchangeSession: (...args: unknown[]) => exchangeSession(...args),
      search: vi.fn().mockResolvedValue({ query: "", results: [] }),
      getGraph: vi.fn(),
      getTimeline: vi.fn(),
      getHealth: vi.fn(),
      getNote: vi.fn(),
      saveNote: vi.fn(),
      captureNote: vi.fn(),
    },
    isApiError: (error: unknown, status?: number) =>
      error instanceof actual.ApiError &&
      (status === undefined || error.status === status),
    errorMessage: (error: unknown) =>
      error instanceof Error ? error.message : String(error),
  };
});

describe("Dashboard", () => {
  it("shows the token gate when the server rejects with 401", async () => {
    listNotes.mockRejectedValue(new ApiError(401, "no cookie"));
    render(<Dashboard />);
    expect(await screen.findByRole("heading", { name: "brainbag" })).toBeInTheDocument();
  });

  it("renders the browse surface once notes load", async () => {
    listNotes.mockResolvedValue({
      notes: [
        {
          path: "notes/a.md",
          title: "Alpha",
          permalink: "alpha",
          tags: [],
          mtime: 1,
          wordCount: 1,
          snippet: null,
        },
      ],
    });
    render(<Dashboard />);
    expect(await screen.findByRole("list", { name: "Notes" })).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
  });
});
