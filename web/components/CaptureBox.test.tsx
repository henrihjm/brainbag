import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { NoteDetail } from "../lib/types";
import { CaptureBox } from "./CaptureBox";

const captured: NoteDetail = {
  path: "notes/quick-thought.md",
  title: "Quick thought",
  permalink: "quick-thought",
  noteType: null,
  tags: ["idea"],
  frontmatter: {},
  body: "an idea worth keeping",
  mtime: 1_700_000_000_000,
  created: 1_700_000_000_000,
  backlinks: [],
  baseHash: "hash-1",
};

function fillForm() {
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Quick thought" },
  });
  fireEvent.change(screen.getByLabelText(/Thought/), {
    target: { value: "an idea worth keeping" },
  });
  fireEvent.change(screen.getByLabelText(/Tags/), { target: { value: "idea, mcp," } });
  fireEvent.change(screen.getByLabelText(/Category/), {
    target: { value: "decision" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Capture" }));
}

describe("CaptureBox", () => {
  it("posts title, body, parsed tags, and category", async () => {
    const capture = vi.fn().mockResolvedValue(captured);
    render(<CaptureBox capture={capture} onOpenNote={vi.fn()} />);
    fillForm();

    await waitFor(() =>
      expect(capture).toHaveBeenCalledWith({
        title: "Quick thought",
        body: "an idea worth keeping",
        tags: ["idea", "mcp"],
        category: "decision",
      }),
    );
    expect(await screen.findByText("Captured.")).toBeInTheDocument();
  });

  it("offers a link to the new note and a reset", async () => {
    const capture = vi.fn().mockResolvedValue(captured);
    const onOpenNote = vi.fn();
    render(<CaptureBox capture={capture} onOpenNote={onOpenNote} />);
    fillForm();

    fireEvent.click(await screen.findByRole("button", { name: "Open note" }));
    expect(onOpenNote).toHaveBeenCalledWith("notes/quick-thought.md");

    fireEvent.click(screen.getByRole("button", { name: "Capture another" }));
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
  });

  it("surfaces capture failures", async () => {
    const capture = vi.fn().mockRejectedValue(new Error("permalink collision"));
    render(<CaptureBox capture={capture} onOpenNote={vi.fn()} />);
    fillForm();

    expect(await screen.findByRole("alert")).toHaveTextContent("permalink collision");
  });

  it("refuses to submit without a title", () => {
    const capture = vi.fn();
    render(<CaptureBox capture={capture} onOpenNote={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Capture" }));
    expect(capture).not.toHaveBeenCalled();
  });
});
