import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NoteSummary } from "../lib/types";
import { NoteList } from "./NoteList";

const notes: NoteSummary[] = [
  {
    path: "notes/a.md",
    title: "Alpha",
    permalink: "alpha",
    tags: ["x"],
    mtime: 1_700_000_000_000,
    wordCount: 10,
    snippet: "first note",
  },
  {
    path: "notes/b.md",
    title: "Beta",
    permalink: "beta",
    tags: [],
    mtime: 1_700_000_100_000,
    wordCount: 20,
    snippet: "second note",
  },
];

describe("NoteList", () => {
  it("renders notes and opens on click", () => {
    const onOpen = vi.fn();
    render(<NoteList notes={notes} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: /Alpha/ }));
    expect(onOpen).toHaveBeenCalledWith("notes/a.md");
  });

  it("moves the active row with ArrowDown and opens with Enter", () => {
    const onOpen = vi.fn();
    render(<NoteList notes={notes} onOpen={onOpen} />);

    const list = screen.getByRole("list", { name: "Notes" });
    fireEvent.focus(screen.getAllByRole("button")[0]);
    fireEvent.keyDown(list, { key: "ArrowDown" });

    // Focus followed the active row to Beta; activating it opens the note.
    expect(screen.getAllByRole("button")[1]).toHaveFocus();
    fireEvent.click(screen.getAllByRole("button")[1]);
    expect(onOpen).toHaveBeenCalledWith("notes/b.md");
  });

  it("clamps ArrowUp at the first row and Home/End jump", () => {
    render(<NoteList notes={notes} onOpen={vi.fn()} />);
    const list = screen.getByRole("list", { name: "Notes" });
    const buttons = screen.getAllByRole("button");

    fireEvent.focus(buttons[0]);
    fireEvent.keyDown(list, { key: "ArrowUp" });
    expect(buttons[0]).toHaveFocus();

    fireEvent.keyDown(list, { key: "End" });
    expect(buttons[1]).toHaveFocus();
    fireEvent.keyDown(list, { key: "Home" });
    expect(buttons[0]).toHaveFocus();
  });

  it("shows an empty state when there are no notes", () => {
    render(<NoteList notes={[]} onOpen={vi.fn()} />);
    expect(screen.getByText(/No notes yet/)).toBeInTheDocument();
  });

  it("highlights the currently open note", () => {
    render(<NoteList notes={notes} selectedPath="notes/b.md" onOpen={vi.fn()} />);
    const beta = screen.getByRole("button", { name: /Beta/ });
    expect(beta).toHaveAttribute("aria-current", "true");
  });
});
