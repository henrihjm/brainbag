import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ConflictError, api, encodeNotePath } from "./api";
import type { NoteDetail } from "./types";

const diskNote: NoteDetail = {
  path: "notes/auth-flow.md",
  title: "Auth flow",
  permalink: "auth-flow",
  noteType: "note",
  tags: ["auth"],
  frontmatter: { title: "Auth flow" },
  body: "the version now on disk",
  mtime: 1700000100000,
  created: 1699000000000,
  backlinks: [],
  baseHash: "abc123",
};

function respond(status: number, body: unknown): Response {
  const payload = body === null ? "" : JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: body === null ? undefined : { "content-type": "application/json" },
  });
}

describe("api client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps a 409 save onto ConflictError carrying the on-disk note", async () => {
    fetchMock.mockResolvedValue(respond(409, diskNote));

    const conflict = await api
      .saveNote("notes/auth-flow.md", { body: "draft" }, "def456")
      .catch((error: unknown) => error);

    expect(conflict).toBeInstanceOf(ConflictError);
    expect((conflict as ConflictError).onDisk).toEqual(diskNote);
    expect((conflict as ConflictError).status).toBe(409);
  });

  it("ConflictError is an ApiError with status 409", async () => {
    fetchMock.mockResolvedValue(respond(409, diskNote));
    const error = await api
      .saveNote("notes/auth-flow.md", { body: "draft" }, "def456")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
  });

  it("saves with If-Match quoting the baseHash and JSON content type", async () => {
    fetchMock.mockResolvedValue(respond(200, diskNote));

    await api.saveNote("notes/auth-flow.md", { body: "draft" }, "def456");

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("if-match")).toBe('"def456"');
    expect(headers.get("content-type")).toBe("application/json");
    expect(init.method).toBe("PUT");
  });

  it("percent-encodes note path segments", () => {
    expect(encodeNotePath("notes/my note.md")).toBe("notes/my%20note.md");
  });

  it("wraps a non-ok error body into ApiError", async () => {
    fetchMock.mockResolvedValue(respond(500, { error: "index rebuild failed" }));

    const error = await api.listNotes().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).message).toBe("index rebuild failed");
  });

  it("reports 401 as a token problem", async () => {
    fetchMock.mockResolvedValue(respond(401, { error: "unauthorized" }));

    const error = await api.listNotes().catch((e: unknown) => e);

    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).message).toContain("token");
  });

  it("turns network failures into ApiError with status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    const error = await api.listNotes().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(0);
  });

  it("exchanges the session token via POST /api/session", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await expect(api.exchangeSession("secret-token")).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/session");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ token: "secret-token" });
  });

  it("encodes the search query", async () => {
    fetchMock.mockResolvedValue(respond(200, { query: "a b", results: [] }));

    await api.search("a b");

    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe("/api/search?q=a%20b");
  });
});
