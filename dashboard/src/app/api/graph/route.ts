import { getStore } from "@/lib/store-root";
import { storeErrorResponse } from "@/lib/api/errors";

export const dynamic = "force-dynamic";

/** GET /api/graph — nodes and relation edges (dangling edges carry target: null). */
export async function GET(): Promise<Response> {
  try {
    const graph = await getStore().graph();
    return Response.json(graph);
  } catch (e) {
    return storeErrorResponse(e);
  }
}
