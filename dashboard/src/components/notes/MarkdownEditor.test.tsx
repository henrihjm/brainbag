import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "./MarkdownEditor";
import { makeEntity } from "@/test/helpers";
import type { Entity } from "@/lib/store";

const FINGERPRINT = { mtimeMs: 1000, size: 50 };

type Callback = (entity: Entity) => void;

function renderEditor(overrides: { onSaved?: Callback; onDiscard?: Callback } = {}) {
  const props = {
    notePath: "notes/example.md",
    initialRaw: "original bytes",
    initialFingerprint: FINGERPRINT,
    onSaved: overrides.onSaved ?? (vi.fn() as Callback),
    onDiscard: overrides.onDiscard ?? (vi.fn() as Callback),
  };
  render(<MarkdownEditor {...props} />);
  return props;
}

describe("MarkdownEditor", () => {
  it("saves raw text via PATCH with the fingerprint and reports success", async () => {
    const user = userEvent.setup();
    const savedEntity = makeEntity({ raw: "edited bytes", fingerprint: { mtimeMs: 2000, size: 60 } });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ entity: savedEntity }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { onSaved } = renderEditor();

    await user.type(screen.getByRole("textbox", { name: "Note source" }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(savedEntity));
    expect(await screen.findByText("Saved to disk.")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/notes/notes%2Fexample.md");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({
      raw: "original bytes!",
      ifUnchangedSince: FINGERPRINT,
    });
  });

  it("renders the conflict banner on 409 and never overwrites", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "CONFLICT", message: "The note changed on disk" }), { status: 409 }),
      ),
    );
    const onSaved = vi.fn<Callback>();
    renderEditor({ onSaved });

    await user.click(screen.getByRole("button", { name: "Save" }));

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent("changed on disk since you opened it");
    expect(banner).toHaveTextContent("not overwritten");
    expect(screen.getByRole("button", { name: "Reload their version" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard my edit" })).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    // The editor content is preserved for both recoveries.
    expect(screen.getByRole("textbox", { name: "Note source" })).toHaveValue("original bytes");
  });

  it("reloads the file from disk when recovering from a conflict", async () => {
    const user = userEvent.setup();
    const freshEntity = makeEntity({ raw: "their version", fingerprint: { mtimeMs: 3000, size: 70 } });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "CONFLICT", message: "changed" }), { status: 409 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ entity: freshEntity }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { onDiscard } = renderEditor();

    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Reload their version" }));

    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByRole("textbox", { name: "Note source" })).toHaveValue("their version");
    expect(onDiscard).toHaveBeenCalledWith(freshEntity);
  });

  it("keeps the edit in the editor on a non-conflict failure", async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "VALIDATION", message: "bad body" }), { status: 400 }),
      ),
    );
    renderEditor();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("bad body");
    expect(screen.getByRole("textbox", { name: "Note source" })).toHaveValue("original bytes");
  });
});
