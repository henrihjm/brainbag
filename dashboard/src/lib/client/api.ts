/**
 * Typed fetch wrappers for the dashboard's own API. Non-OK responses become
 * ApiError with the server's StoreError code — screens branch on `status`,
 * never on string matching.
 */

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let code = "INTERNAL";
  let message = `Request failed with status ${response.status}`;
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown };
    if (typeof body.error === "string") code = body.error;
    if (typeof body.message === "string") message = body.message;
  } catch {
    // Non-JSON error body — fall back to the status-line message.
  }
  return new ApiError(response.status, code, message);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw await parseErrorResponse(response);
  return (await response.json()) as T;
}

export interface CreateEntityBody {
  title: string;
  type: string;
  tags: string[];
  content: string;
  observations: { category: string; content: string; tags: string[] }[];
  relations: { predicate: string; target: string }[];
  folder?: string;
}

export function createEntity(body: CreateEntityBody): Promise<{ path: string }> {
  return request("/api/entities", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * The note API exposes the store-relative path as a single route segment
 * (`api/notes/[path]`), so the whole path — slashes included — must be
 * percent-encoded into one segment.
 */
export function noteApiUrl(notePath: string): string {
  return `/api/notes/${encodeURIComponent(notePath)}`;
}

export async function deleteNote(notePath: string): Promise<void> {
  const response = await fetch(noteApiUrl(notePath), {
    method: "DELETE",
  });
  if (!response.ok) throw await parseErrorResponse(response);
}
