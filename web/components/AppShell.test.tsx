import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";

function stubConfirm(accept: boolean) {
  return vi.spyOn(window, "confirm").mockReturnValue(accept);
}

describe("AppShell", () => {
  it("renders the six surface tabs and marks the active one", () => {
    const onNavigate = vi.fn();
    render(
      <AppShell active="browse" onNavigate={onNavigate}>
        <p>content</p>
      </AppShell>,
    );
    for (const label of ["Browse", "Search", "Graph", "Timeline", "Health", "Capture"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Browse" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("navigates when clean", () => {
    const onNavigate = vi.fn();
    const confirm = stubConfirm(true);
    render(
      <AppShell active="browse" onNavigate={onNavigate}>
        <p>content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onNavigate).toHaveBeenCalledWith("search");
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks before navigating away with unsaved work and honors the answer", () => {
    const onNavigate = vi.fn();
    const confirm = stubConfirm(false);
    render(
      <AppShell active="browse" onNavigate={onNavigate} dirty>
        <p>content</p>
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(confirm).toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(onNavigate).toHaveBeenCalledWith("search");
  });
});
