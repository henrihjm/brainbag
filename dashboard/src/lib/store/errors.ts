export type StoreErrorCode =
  | "PATH_OUTSIDE_STORE"
  | "NOT_FOUND"
  | "CONFLICT"
  | "PERMALINK_COLLISION"
  | "PARSE_ERROR"
  | "VALIDATION";

export class StoreError extends Error {
  readonly code: StoreErrorCode;
  /** Store-relative path involved, when the error is about a specific file. */
  readonly filePath: string | undefined;

  constructor(code: StoreErrorCode, message: string, filePath?: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.filePath = filePath;
  }
}

/** HTTP status for each store error code, used by the API route handlers. */
export function storeErrorStatus(code: StoreErrorCode): number {
  switch (code) {
    case "PATH_OUTSIDE_STORE":
    case "VALIDATION":
      return 400;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
    case "PERMALINK_COLLISION":
      return 409;
    case "PARSE_ERROR":
      return 422;
  }
}
