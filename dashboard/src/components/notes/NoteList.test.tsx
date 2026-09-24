import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NoteList } from "./NoteList";
import { makeEntity } from "@/test/helpers";

describe("NoteList", () => {
  it("renders title links, type, tags and modified time", () => {
    const entity = makeEntity({
      title: "Authentication Approaches",
      type: "decision",
      tags: ["security", "auth"],
      updatedAt: "2026-09-24T10:05:00.000Z",
    });
    render(<NoteList entities={[entity]} />);

    const link = screen.getByRole("link", { name: "Authentication Approaches" });
    expect(link).toHaveAttribute("href", "/notes/notes/example.md");
    expect(screen.getByText("decision")).toBeInTheDocument();
    expect(screen.getAllByText("#security")).toHaveLength(1);
    expect(screen.getByText("2026-09-24 10:05 UTC")).toBeInTheDocument();
  });

  it("renders every row", () => {
    render(
      <NoteList
        entities={[
          makeEntity({ path: "a.md", title: "A" }),
          makeEntity({ path: "b.md", title: "B" }),
        ]}
      />,
    );
    expect(screen.getByRole("link", { name: "A" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "B" })).toBeInTheDocument();
  });
});
