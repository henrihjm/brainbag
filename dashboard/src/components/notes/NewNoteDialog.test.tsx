import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
}));

import { NewNoteDialog } from "./NewNoteDialog";

beforeEach(() => {
  push.mockClear();
});

describe("NewNoteDialog", () => {
  it("opens from the closed state and posts the create payload", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ path: "projects/new-thing.md" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<NewNoteDialog folders={["projects"]} />);

    await user.click(screen.getByRole("button", { name: "New note" }));
    await user.type(screen.getByPlaceholderText("Authentication notes"), "New Thing");
    // Type defaults to "note" — clear before entering a different type.
    await user.clear(screen.getByLabelText("Type"));
    await user.type(screen.getByLabelText("Type"), "project");
    await user.type(screen.getByLabelText("Folder"), "projects");
    await user.type(screen.getByLabelText(/Tags/), "security, ui");
    // fireEvent.change: user.type parses "[decision]" as a keyboard key spec.
    fireEvent.change(screen.getByRole("textbox", { name: /Initial observations/ }), {
      target: { value: "- [decision] file-first #architecture" },
    });
    await user.click(screen.getByRole("button", { name: "Create note" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes/projects/new-thing.md"));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      title: "New Thing",
      type: "project",
      tags: ["security", "ui"],
      content: "",
      observations: [{ category: "decision", content: "file-first", tags: ["architecture"] }],
      relations: [],
      folder: "projects",
    });
  });

  it("opens via openInitially (seed-note CTA) and validates the title", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<NewNoteDialog openInitially folders={[]} />);

    await user.click(screen.getByRole("button", { name: "Create note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Title is required.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces a server error without navigating", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "PERMALINK_COLLISION", message: "Permalink \"x\" is already used by a.md" }), { status: 422 }),
      ),
    );
    render(<NewNoteDialog openInitially folders={[]} />);

    await user.type(screen.getByPlaceholderText("Authentication notes"), "X");
    await user.click(screen.getByRole("button", { name: "Create note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent('Permalink "x" is already used by a.md');
    expect(push).not.toHaveBeenCalled();
  });
});
