import { getStore } from "@/lib/store-root";
import { storeErrorResponse } from "@/lib/api/errors";
import type { SearchOptions } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/search?q=&tag=&type=&folder=&limit= — substring search with snippets. */
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const q = params.get("q") ?? "";
    const opts: SearchOptions = {};
    const tag = params.get("tag");
    const type = params.get("type");
    const folder = params.get("folder");
    const limit = params.get("limit");
    if (tag) opts.tag = tag;
    if (type) opts.type = type;
    if (folder) opts.folder = folder;
    if (limit) {
      const parsed = Number(limit);
      if (Number.isFinite(parsed) && parsed > 0) opts.limit = Math.floor(parsed);
    }

    const results = await getStore().search(q, opts);
    return Response.json({ query: q, results });
  } catch (e) {
    return storeErrorResponse(e);
  }
}
