import { getStore } from "@/lib/store-root";
import { storeErrorResponse, readJsonBody } from "@/lib/api/errors";
import { parseEntityInput, parseFingerprint } from "@/lib/api/validate";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string }> };

function decodeNotePath(raw: string): string {
  return raw
    .split("/")
    .map((segment) => decodeURIComponent(segment))
    .join("/");
}

/** GET /api/notes/<path> — full entity with backlinks, raw text, fingerprint. */
export async function GET(_request: Request, ctx: RouteContext): Promise<Response> {
  try {
    const { path } = await ctx.params;
    const entity = await getStore().read(decodeNotePath(path));
    return Response.json({ entity });
  } catch (e) {
    return storeErrorResponse(e);
  }
}

/**
 * PUT /api/notes/<path> — update with external-change detection.
 * Body: EntityInput + ifUnchangedSince { mtimeMs, size }. Stale fingerprint → 409, never an overwrite.
 */
export async function PUT(request: Request, ctx: RouteContext): Promise<Response> {
  try {
    const { path } = await ctx.params;
    const body = await readJsonBody(request);
    const input = parseEntityInput(body);
    const ifUnchangedSince = parseFingerprint(body);
    const entity = await getStore().update(decodeNotePath(path), input, ifUnchangedSince);
    return Response.json({ entity });
  } catch (e) {
    return storeErrorResponse(e);
  }
}

/** PUT-with-raw variant for files the structured parser rejected. Same conflict contract. */
export async function PATCH(request: Request, ctx: RouteContext): Promise<Response> {
  try {
    const { path } = await ctx.params;
    const body = (await readJsonBody(request)) as { raw?: unknown; ifUnchangedSince?: unknown };
    if (typeof body.raw !== "string") {
      return Response.json({ error: "VALIDATION", message: "raw must be a string" }, { status: 400 });
    }
    const ifUnchangedSince = parseFingerprint(body);
    const entity = await getStore().writeRaw(decodeNotePath(path), body.raw, ifUnchangedSince);
    return Response.json({ entity });
  } catch (e) {
    return storeErrorResponse(e);
  }
}

/** DELETE /api/notes/<path> — confirmed delete of the Markdown file (git history is recovery). */
export async function DELETE(_request: Request, ctx: RouteContext): Promise<Response> {
  try {
    const { path } = await ctx.params;
    await getStore().delete(decodeNotePath(path));
    return new Response(null, { status: 204 });
  } catch (e) {
    return storeErrorResponse(e);
  }
}
