import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TimelineNote } from "../lib/types";
import { TimelineList } from "./TimelineList";

const NOW = new Date("2026-09-24T12:00:00Z");

function note(path: string, ts: number, created: number | null = ts): TimelineNote {
  return { path, title: path, created, mtime: ts };
}

describe("TimelineList", () => {
  it("renders day and week buckets with counts", () => {
    const notes = [
      note("a.md", NOW.getTime() - 86_400_000), // yesterday
      note("b.md", NOW.getTime() - 10 * 86_400_000), // last week
    ];
    render(<TimelineList notes={notes} onOpen={vi.fn()} now={NOW} />);

    expect(screen.getByText(/Yesterday/)).toBeInTheDocument();
    expect(screen.getByText(/Week of/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /b\.md/ })).toBeInTheDocument();
  });

  it("opens notes from buckets", () => {
    const onOpen = vi.fn();
    render(
      <TimelineList
        notes={[note("today.md", NOW.getTime())]}
        onOpen={onOpen}
        now={NOW}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /today\.md/ }));
    expect(onOpen).toHaveBeenCalledWith("today.md");
  });

  it("shows an empty state", () => {
    render(<TimelineList notes={[]} onOpen={vi.fn()} now={NOW} />);
    expect(screen.getByText(/Nothing on the timeline yet/)).toBeInTheDocument();
  });
});
