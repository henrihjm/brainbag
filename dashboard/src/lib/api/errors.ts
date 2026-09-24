import { StoreError, storeErrorStatus } from "@/lib/store";

/**
 * Map a thrown store error to a JSON response. StoreError codes drive the
 * status (404 not-found, 409 conflict, 422 parse error, 400 path safety and
 * validation); anything else is an unexpected 500 — logged, never detailed.
 */
export function storeErrorResponse(e: unknown): Response {
  if (e instanceof StoreError) {
    return Response.json(
      {
        error: e.code,
        message: e.message,
        ...(e.filePath ? { path: e.filePath } : {}),
      },
      { status: storeErrorStatus(e.code) },
    );
  }
  console.error("[api] unexpected error:", e);
  return Response.json(
    { error: "INTERNAL", message: "Unexpected server error" },
    { status: 500 },
  );
}

export async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new StoreError("VALIDATION", "Request body must be valid JSON");
  }
}
