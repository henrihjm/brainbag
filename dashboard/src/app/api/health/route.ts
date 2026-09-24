import { getStore } from "@/lib/store-root";
import { storeErrorResponse } from "@/lib/api/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/health — parse errors, dangling relations, permalink collisions,
 * plus a best-effort `basic-memory status` probe (quiet status, not an error).
 */
export async function GET(): Promise<Response> {
  try {
    const report = await getStore().health();
    return Response.json(report);
  } catch (e) {
    return storeErrorResponse(e);
  }
}
