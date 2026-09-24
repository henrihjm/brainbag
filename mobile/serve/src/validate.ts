export interface CaptureInput {
  readonly id: string;
  readonly title: string | undefined;
  readonly text: string;
  readonly folder: string | undefined;
}

export type CaptureParseResult =
  { ok: true; value: CaptureInput } | { ok: false; error: string };

/** Client-generated capture id: a UUID or similar token, 8-128 chars. */
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{7,127}$/;
const MAX_TEXT_LENGTH = 100_000;
const MAX_TITLE_LENGTH = 300;
const MAX_FOLDER_LENGTH = 200;

/**
 * Validates the capture request body. Unknown fields are ignored; everything
 * that reaches the write path is bounded and typed.
 */
export function parseCaptureInput(body: unknown): CaptureParseResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "body must be a JSON object" };
  }
  const record = body as Record<string, unknown>;

  const id = record.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    return {
      ok: false,
      error:
        'id must be a client-generated id of 8-128 characters (letters, digits, "-", "_")',
    };
  }

  const text = record.text;
  if (typeof text !== "string" || text.trim().length === 0) {
    return { ok: false, error: "text must be a non-empty string" };
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      error: `text must be at most ${MAX_TEXT_LENGTH} characters`,
    };
  }

  let title: string | undefined;
  if (record.title !== undefined) {
    if (typeof record.title !== "string" || record.title.trim().length === 0) {
      return {
        ok: false,
        error: "title must be a non-empty string when present",
      };
    }
    if (record.title.length > MAX_TITLE_LENGTH) {
      return {
        ok: false,
        error: `title must be at most ${MAX_TITLE_LENGTH} characters`,
      };
    }
    title = record.title.trim();
  }

  let folder: string | undefined;
  if (record.folder !== undefined) {
    if (
      typeof record.folder !== "string" ||
      record.folder.trim().length === 0
    ) {
      return {
        ok: false,
        error: "folder must be a non-empty string when present",
      };
    }
    if (record.folder.length > MAX_FOLDER_LENGTH) {
      return {
        ok: false,
        error: `folder must be at most ${MAX_FOLDER_LENGTH} characters`,
      };
    }
    folder = record.folder.trim();
  }

  return { ok: true, value: { id, title, text, folder } };
}
