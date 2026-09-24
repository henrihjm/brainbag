import type { FastifyInstance } from "fastify";
import type { SearchResult } from "../mcp-client.js";
import { McpChildDownError } from "../mcp-client.js";

export interface SearchRouteDeps {
  readonly search: (query: string) => Promise<SearchResult[]>;
}

export function registerSearchRoutes(
  app: FastifyInstance,
  deps: SearchRouteDeps,
): void {
  app.get<{ Querystring: { q?: string } }>(
    "/api/search",
    async (request, reply) => {
      const q = request.query.q;
      if (typeof q !== "string" || q.trim().length === 0) {
        return reply
          .code(400)
          .send({ error: 'missing required query parameter "q"' });
      }
      try {
        return await deps.search(q.trim());
      } catch (err) {
        if (err instanceof McpChildDownError) {
          // Visible degraded state, never silently empty results.
          return reply
            .code(503)
            .send({ error: "search unavailable — basic-memory child is down" });
        }
        throw err;
      }
    },
  );
}
