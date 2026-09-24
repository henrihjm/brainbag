import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConflictError } from "../lib/api";
import type {
  NoteDetail as NoteDetailData,
  SaveInput,
} from "../lib/types";
import { NoteEditor } from "./NoteEditor";

const note: NoteDetailData = {
  path: "notes/auth-flow.md",
  title: "Auth flow",
  permalink: "auth-flow",
  noteType: null,
  tags: [],
  frontmatter: {},
  body: "original body",
  mtime: 1_700_000_000_000,
  created: null,
  backlinks: [],
  baseHash: "base-1",
};

const onDisk: NoteDetailData = {
  ...note,
  body: "rewritten by an MCP client",
  baseHash: "disk-2",
};

const saved: NoteDetailData = { ...note, body: "my draft", baseHash: "saved-2" };

function renderEditor(overrides?: {
  save?: (path: string, input: SaveInput, baseHash: string) => Promise<NoteDetailData>;
  reload?: () => Promise<NoteDetailData>;
  onSaved?: (note: NoteDetailData) => void;
}) {
  const save = vi.fn(overrides?.save);
  const reload =
    overrides?.reload !== undefined
      ? vi.fn(overrides.reload)
      : vi.fn(async () => ({ ...note, baseHash: "base-1" }));
  const onSaved = vi.fn(overrides?.onSaved);
  const onDirtyChange = vi.fn();
  const onClose = vi.fn();
  render(
    <NoteEditor
      note={note}
      save={save}
      reload={reload}
      onSaved={onSaved}
      onDirtyChange={onDirtyChange}
      onClose={onClose}
    />,
  );
  return { save, reload, onSaved, onDirtyChange, onClose };
}

describe("NoteEditor", () => {
  it("starts clean with Save disabled", () => {
    renderEditor();
    expect(screen.getByLabelText("Note body")).toHaveValue("original body");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("marks the draft dirty and saves with the current baseline", async () => {
    const { save, onSaved, onDirtyChange } = renderEditor();
    save.mockResolvedValue(saved);

    fireEvent.change(screen.getByLabelText("Note body"), {
      target: { value: "my draft" },
    });
    await waitFor(() => expect(onDirtyChange).toHaveBeenCalledWith(true));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Saved.");
    expect(save).toHaveBeenCalledWith("notes/auth-flow.md", { body: "my draft" }, "base-1");
    expect(onSaved).toHaveBeenCalledWith(saved);
  });

  it("renders the 409 conflict side-by-side and can re-apply the draft onto latest", async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new ConflictError(onDisk))
      .mockResolvedValueOnce({ ...saved, baseHash: "disk-2" });
    renderEditor({ save });

    fireEvent.change(screen.getByLabelText("Note body"), {
      target: { value: "my draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    // Side-by-side: nothing overwritten, both versions visible.
    expect(await screen.findByText("Your draft")).toBeInTheDocument();
    expect(screen.getByText("On disk")).toBeInTheDocument();
    expect(screen.getByText("rewritten by an MCP client")).toBeInTheDocument();

    // Re-apply: save the same draft against the on-disk baseHash.
    fireEvent.click(screen.getByRole("button", { name: "Save draft onto latest" }));
    await waitFor(() =>
      expect(save).toHaveBeenLastCalledWith(
        "notes/auth-flow.md",
        { body: "my draft" },
        "disk-2",
      ),
    );
  });

  it("discarding the draft adopts the on-disk version", async () => {
    const save = vi.fn().mockRejectedValue(new ConflictError(onDisk));
    const reload = vi.fn().mockResolvedValue(onDisk);
    renderEditor({ save, reload });

    fireEvent.change(screen.getByLabelText("Note body"), {
      target: { value: "my draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard my draft" }));

    await waitFor(() =>
      expect(screen.getByLabelText("Note body")).toHaveValue(
        "rewritten by an MCP client",
      ),
    );
    expect(screen.queryByText("Your draft")).not.toBeInTheDocument();
  });

  it("surfaces an external change on window focus with load-fresh and keep-draft", async () => {
    const reload = vi.fn().mockResolvedValue(onDisk);
    renderEditor({ reload });

    await waitFor(() =>
      fireEvent(window, new Event("focus")),
    );
    expect(await screen.findByText("Changed outside")).toBeInTheDocument();

    // Keep the draft: the badge dismisses and the draft stays.
    fireEvent.click(screen.getByRole("button", { name: "Keep my draft" }));
    expect(screen.queryByText("Changed outside")).not.toBeInTheDocument();

    // Load fresh replaces the draft with the on-disk version.
    fireEvent(window, new Event("focus"));
    fireEvent.click(await screen.findByRole("button", { name: "Load fresh" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Note body")).toHaveValue(
        "rewritten by an MCP client",
      ),
    );
  });

  it("surfaces save failures other than 409 as errors", async () => {
    const save = vi.fn().mockRejectedValue(new Error("index rebuild failed"));
    renderEditor({ save });

    fireEvent.change(screen.getByLabelText("Note body"), {
      target: { value: "my draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("index rebuild failed");
    expect(screen.queryByText("Your draft")).not.toBeInTheDocument();
  });
});
