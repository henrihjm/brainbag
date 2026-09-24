import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GraphData } from "../lib/types";
import { GraphCanvas } from "./GraphCanvas";

// jsdom has no WebGL — the sigma stage is mocked; its wiring is exercised by
// the browser harness PR. This file owns the accessible list contract.
vi.mock("./GraphStage", () => ({
  default: ({ graph, onOpenNote }: { graph: GraphData; onOpenNote: (p: string) => void }) => (
    <div data-testid="stage" data-nodes={graph.nodes.length} onClick={() => onOpenNote(graph.nodes[0].path)} />
  ),
}));

const graph: GraphData = {
  nodes: [
    { id: "alpha", label: "Alpha", path: "notes/a.md" },
    { id: "beta", label: "Beta", path: "notes/b.md" },
  ],
  edges: [{ source: "alpha", target: "beta", kind: "wikilink", label: null }],
};

describe("GraphCanvas", () => {
  it("renders the canvas placeholder and the accessible list of the same nodes", async () => {
    render(<GraphCanvas graph={graph} onOpenNote={vi.fn()} />);
    // The sigma stage is dynamically imported; the loading fallback renders
    // first and the chunk swaps in after a microtask.
    expect(await screen.findByTestId("stage")).toHaveAttribute("data-nodes", "2");
    expect(screen.getByText("Notes in graph (2)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Beta" })).toBeInTheDocument();
    expect(screen.getByText("Links (1)")).toBeInTheDocument();
    expect(screen.getByText(/alpha → beta/)).toBeInTheDocument();
  });

  it("opens a note from the list view", () => {
    const onOpenNote = vi.fn();
    render(<GraphCanvas graph={graph} onOpenNote={onOpenNote} />);
    fireEvent.click(screen.getByRole("button", { name: "Beta" }));
    expect(onOpenNote).toHaveBeenCalledWith("notes/b.md");
  });

  it("shows an empty state before any links exist", () => {
    render(<GraphCanvas graph={{ nodes: [], edges: [] }} onOpenNote={vi.fn()} />);
    expect(screen.getByText(/No notes to graph yet/)).toBeInTheDocument();
    expect(screen.queryByTestId("stage")).not.toBeInTheDocument();
  });
});
