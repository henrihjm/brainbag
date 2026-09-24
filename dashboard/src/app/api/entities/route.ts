import { getStore } from "@/lib/store-root";
import { storeErrorResponse, readJsonBody } from "@/lib/api/errors";
import { parseEntityInput } from "@/lib/api/validate";
import type { ListOptions } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/entities?folder=&type=&tag=&sortBy=&sortDir= — browse the store. */
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const opts: ListOptions = {};
    const folder = params.get("folder");
    const type = params.get("type");
    const tag = params.get("tag");
    const sortBy = params.get("sortBy");
    const sortDir = params.get("sortDir");
    if (folder) opts.folder = folder;
    if (type) opts.type = type;
    if (tag) opts.tag = tag;
    if (sortBy === "title" || sortBy === "type" || sortBy === "updatedAt") opts.sortBy = sortBy;
    if (sortDir === "asc" || sortDir === "desc") opts.sortDir = sortDir;

    const entities = await getStore().list(opts);
    return Response.json({ entities });
  } catch (e) {
    return storeErrorResponse(e);
  }
}

/** POST /api/entities — create a note. Body: EntityInput (+ optional folder). */
export async function POST(request: Request): Promise<Response> {
  try {
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const input = parseEntityInput(body);
    const folder = typeof body.folder === "string" ? body.folder : "";
    const { path } = await getStore().create(input, folder);
    return Response.json({ path }, { status: 201 });
  } catch (e) {
    return storeErrorResponse(e);
  }
}
