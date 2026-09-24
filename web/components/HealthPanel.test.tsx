import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { HealthFinding } from "../lib/types";
import { HealthPanel } from "./HealthPanel";

const findings: HealthFinding[] = [
  {
    check: "stale",
    severity: "warning",
    path: "notes/old.md",
    message: "Untouched for 120 days",
    detail: null,
  },
  {
    check: "orphan",
    severity: "info",
    path: "notes/island.md",
    message: "No inbound links",
    detail: null,
  },
  {
    check: "secret_candidate",
    severity: "high",
    path: "notes/creds.md",
    message: "Looks like an API key",
    detail: "sk-…",
  },
];

describe("HealthPanel", () => {
  it("groups findings by check with the worst severity first", () => {
    render(<HealthPanel findings={findings} onOpenNote={vi.fn()} />);
    const headings = screen.getAllByRole("heading", { level: 3 });
    const labels = headings.map((heading) => heading.textContent);
    expect(labels[0]).toMatch(/Possible secrets/);
    expect(labels).toHaveLength(3);
  });

  it("names the rule and links the rationale to AGENTS.md", () => {
    render(<HealthPanel findings={findings} onOpenNote={vi.fn()} />);
    expect(
      screen.getAllByRole("link", { name: "AGENTS.md" })[0],
    ).toHaveAttribute(
      "href",
      "https://github.com/henrihjm/brainbag/blob/main/AGENTS.md",
    );
    expect(screen.getAllByText(/Secrets, tokens, and credentials/).length).toBeGreaterThan(0);
  });

  it("jumps to the note for a finding", () => {
    const onOpenNote = vi.fn();
    render(<HealthPanel findings={findings} onOpenNote={onOpenNote} />);
    const openButtons = screen.getAllByRole("button", { name: "Open note" });
    fireEvent.click(openButtons[0]); // first row = high severity group
    expect(onOpenNote).toHaveBeenCalledWith("notes/creds.md");
  });

  it("shows a healthy state when there are no findings", () => {
    render(<HealthPanel findings={[]} onOpenNote={vi.fn()} />);
    expect(screen.getByText(/store looks healthy/)).toBeInTheDocument();
  });
});
