// Typed client for the `brainbag serve` JSON API. Every call the UI makes
// goes through here — the single seam between the dashboard and the Rust
// server (see spec: "web/lib/api.ts — the single seam between UI and Rust").
import type {
  CaptureInput,
  GraphData,
  HealthFinding,
  NoteDetail,
  NoteSummary,
  SaveInput,
  SearchResults,
  TimelineNote,
} from "./types";

/** Non-2xx (non-409) response from the API. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/**
 * 409 from PUT /api/notes/{path}: the file changed underneath the editor.
 * Carries the on-disk note so the UI can render the side-by-side conflict
 * state from the spec ("your draft vs. the version now on disk").
 */
export class ConflictError extends ApiError {
  readonly onDisk: NoteDetail;

  constructor(onDisk: NoteDetail) {
    super(409, "note changed on disk");
    this.name = "ConflictError";
    this.onDisk = onDisk;
  }
}

export function isApiError(error: unknown, status?: number): error is ApiError {
  return error instanceof ApiError && (status === undefined || error.status === status);
}

/** Extract a human-readable message from any thrown error. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong";
}

async function parseBody(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (cause) {
    // fetch only rejects on network-level failures (server down, CORS);
    // HTTP errors come back as resolved responses.
    throw new ApiError(0, "could not reach the brainbag server", cause);
  }

  if (!res.ok) {
    const body = await parseBody(res);
    if (res.status === 409) {
      throw new ConflictError(body as NoteDetail);
    }
    throw new ApiError(res.status, messageForStatus(res.status, body), body);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function messageForStatus(status: number, body: unknown): string {
  if (status === 401) return "not signed in — a valid token is required";
  if (status === 404) return "not found";
  if (typeof body === "object" && body !== null && "error" in body) {
    const message = (body as { error?: unknown }).error;
    if (typeof message === "string" && message) return message;
  }
  return `request failed with status ${status}`;
}

/** Percent-encode each path segment so store paths survive as URL parts. */
export function encodeNotePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

export const api = {
  /** GET /api/notes — index-backed list. */
  listNotes(): Promise<{ notes: NoteSummary[] }> {
    return requestJson("/api/notes");
  },

  /** GET /api/notes/{path} — full note with `baseHash` for conflict checks. */
  getNote(path: string): Promise<NoteDetail> {
    return requestJson(`/api/notes/${encodeNotePath(path)}`);
  },

  /**
   * PUT /api/notes/{path} — save only when the file still matches
   * `baseHash`; a 409 surfaces as {@link ConflictError}.
   */
  saveNote(path: string, input: SaveInput, baseHash: string): Promise<NoteDetail> {
    return requestJson(`/api/notes/${encodeNotePath(path)}`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        "if-match": `"${baseHash}"`,
      },
      body: JSON.stringify(input),
    });
  },

  /** POST /api/notes — capture a new note. */
  captureNote(input: CaptureInput): Promise<NoteDetail> {
    return requestJson("/api/notes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  },

  /** GET /api/search — normalized substring over titles, body, tags. */
  search(query: string): Promise<SearchResults> {
    return requestJson(`/api/search?q=${encodeURIComponent(query)}`);
  },

  /** GET /api/graph — nodes + edges from wikilinks and relations. */
  getGraph(): Promise<GraphData> {
    return requestJson("/api/graph");
  },

  /** GET /api/timeline — notes with created/mtime for bucketing. */
  getTimeline(): Promise<{ notes: TimelineNote[] }> {
    return requestJson("/api/timeline");
  },

  /** GET /api/health — shared doctor checks, run on demand. */
  getHealth(): Promise<{ findings: HealthFinding[] }> {
    return requestJson("/api/health");
  },

  /** POST /api/session — exchange the one-time token for the auth cookie. */
  exchangeSession(token: string): Promise<void> {
    return requestJson<void>("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    });
  },
};
