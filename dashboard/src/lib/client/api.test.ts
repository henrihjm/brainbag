import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createEntity, deleteNote } from "./api";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createEntity", () => {
  it("POSTs the body and returns the created path", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ path: "notes/new.md" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await createEntity({
      title: "New",
      type: "note",
      tags: [],
      content: "",
      observations: [],
      relations: [],
      folder: "notes",
    });
    expect(result).toEqual({ path: "notes/new.md" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/entities");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toMatchObject({ title: "New", folder: "notes" });
  });

  it("maps an error response to ApiError with the server code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "PERMALINK_COLLISION", message: "taken" }), { status: 422 }),
      ),
    );
    await expect(
      createEntity({ title: "New", type: "note", tags: [], content: "", observations: [], relations: [] }),
    ).rejects.toMatchObject({ status: 422, code: "PERMALINK_COLLISION" } satisfies Partial<ApiError>);
  });
});

describe("deleteNote", () => {
  it("DELETEs the percent-encoded note path", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await deleteNote("projects/some note.md");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/notes/projects%2Fsome%20note.md");
    expect(init.method).toBe("DELETE");
  });

  it("throws ApiError on failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "NOT_FOUND", message: "gone" }), { status: 404 })),
    );
    await expect(deleteNote("notes/gone.md")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
  });
});
