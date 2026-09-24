import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import Dashboard from "./Dashboard";

const listNotes = vi.fn();
const getNote = vi.fn();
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
      getNote: (...args: unknown[]) => getNote(...args),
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

  it("returns to the notes list from the editor's Close editor button", async () => {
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
    getNote.mockResolvedValue({
      path: "notes/a.md",
      title: "Alpha",
      permalink: "alpha",
      noteType: null,
      tags: [],
      frontmatter: {},
      body: "original body",
      mtime: 1,
      created: null,
      backlinks: [],
      baseHash: "base-1",
    });
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(await screen.findByRole("button", { name: /Alpha/ }));
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByRole("region", { name: "Note editor" })).toBeInTheDocument();

    // Regression: Close editor used to be wired to setEditing(true) — a no-op
    // that left the keyboard-only user stranded in the editor.
    await user.click(screen.getByRole("button", { name: "Close editor" }));
    expect(await screen.findByRole("list", { name: "Notes" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Note editor" })).not.toBeInTheDocument();
  });
});
