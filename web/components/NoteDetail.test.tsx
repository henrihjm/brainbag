import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NoteDetail as NoteDetailData } from "../lib/types";
import { NoteDetail } from "./NoteDetail";

const note: NoteDetailData = {
  path: "notes/auth-flow.md",
  title: "Auth flow",
  permalink: "auth-flow",
  noteType: "note",
  tags: ["auth", "mcp"],
  frontmatter: { title: "Auth flow", tags: ["auth", "mcp"], custom: "kept" },
  body: "# body line\nwith more",
  mtime: 1_700_000_000_000,
  created: null,
  backlinks: ["notes/overview.md"],
  baseHash: "abc",
};

describe("NoteDetail", () => {
  it("renders title, tags, frontmatter, body, and backlinks", () => {
    render(
      <NoteDetail
        note={note}
        onEdit={vi.fn()}
        onClose={vi.fn()}
        onOpenNote={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Auth flow" })).toBeInTheDocument();
    expect(screen.getByLabelText("Tags")).toHaveTextContent("auth");
    expect(screen.getByText("kept")).toBeInTheDocument(); // unknown frontmatter round-trips
    expect(screen.getByText(/body line/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "notes/overview.md" })).toBeInTheDocument();
  });

  it("wires Edit, Close, and backlink jumps", () => {
    const onEdit = vi.fn();
    const onClose = vi.fn();
    const onOpenNote = vi.fn();
    render(
      <NoteDetail note={note} onEdit={onEdit} onClose={onClose} onOpenNote={onOpenNote} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "notes/overview.md" }));
    expect(onOpenNote).toHaveBeenCalledWith("notes/overview.md");
  });
});
