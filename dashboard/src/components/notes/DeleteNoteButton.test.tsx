import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh, back: vi.fn() }),
}));

import { DeleteNoteButton } from "./DeleteNoteButton";

beforeEach(() => {
  push.mockClear();
  refresh.mockClear();
});

describe("DeleteNoteButton", () => {
  it("requires confirmation and names git history as the recovery path", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn());
    render(<DeleteNoteButton notePath="notes/example.md" title="Example Note" />);

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(/git history is the recovery path/);

    await user.click(screen.getByRole("button", { name: "Keep note" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("deletes on confirm, then navigates back to the list", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<DeleteNoteButton notePath="notes/example.md" title="Example Note" />);

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete note" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/notes"));
    expect(refresh).toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/notes/notes%2Fexample.md");
    expect(init.method).toBe("DELETE");
  });

  it("stays on the note with the error when the delete fails", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "NOT_FOUND", message: "gone" }), { status: 404 })),
    );
    render(<DeleteNoteButton notePath="notes/example.md" title="Example Note" />);

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete note" }));

    expect(await screen.findByText("gone")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
