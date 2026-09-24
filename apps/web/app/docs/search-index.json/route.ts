import { loadDocsIndex } from "@/lib/docs-index";

/**
 * GET /docs/search-index.json — the build-time search index.
 *
 * A static route (force-static): the payload is generated at build time from
 * the docs/*.md tree and shipped with the deploy, so the client never needs
 * a server for search.
 */

export const dynamic = "force-static";

export function GET(): Response {
  const { entries } = loadDocsIndex();
  return Response.json(entries, {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
