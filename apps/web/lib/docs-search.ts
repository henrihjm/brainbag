import MiniSearch from "minisearch";

import type { DocsIndexEntry } from "./docs-index";

/**
 * Client-side docs search — safe to import from client components.
 *
 * The wire format is the docs-index entry array itself ({id,title,headings,
 * body,url}[]); the browser builds a MiniSearch instance over it on first
 * use. The view state machine reduces (index status, query, results) into
 * the four observable phases the spec names: idle | querying | results |
 * failed.
 */

/** Where the client fetches the build-time index from. */
export const DOCS_INDEX_URL = "/docs/search-index.json";

/** A doc as indexed by MiniSearch — headings joined into one searchable string. */
export type SearchableDoc = {
  id: string;
  title: string;
  headings: string;
  body: string;
  url: string;
};

const MINISEARCH_OPTIONS = {
  fields: ["title", "headings", "body"],
  storeFields: ["id", "title", "url"],
  searchOptions: {
    prefix: true,
    fuzzy: 0.2,
    boost: { title: 3, headings: 2 },
  },
};

/** Builds a MiniSearch index over docs-index entries. */
export function createDocsSearch(entries: readonly DocsIndexEntry[]): MiniSearch<SearchableDoc> {
  const index = new MiniSearch<SearchableDoc>(MINISEARCH_OPTIONS);
  index.addAll(
    entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      headings: entry.headings.join(" "),
      body: entry.body,
      url: entry.url,
    })),
  );
  return index;
}

export type DocsSearchResult = {
  id: string;
  title: string;
  url: string;
};

/** Runs a search and maps hits to display results. */
export function searchDocs(
  index: MiniSearch<SearchableDoc>,
  query: string,
  limit = 8,
): DocsSearchResult[] {
  return index.search(query).slice(0, limit).map((hit) => {
    const stored = hit as { id?: unknown; title?: unknown; url?: unknown };
    const id = String(stored.id ?? "");
    return {
      id,
      title: typeof stored.title === "string" && stored.title !== "" ? stored.title : id,
      url: typeof stored.url === "string" && stored.url !== "" ? stored.url : "/docs",
    };
  });
}

/** Index lifecycle, tracked separately from the query so the view can show "loading search...". */
export type DocsSearchStatus = "loading" | "ready" | "failed";

export type DocsSearchView = {
  phase: "idle" | "querying" | "results" | "failed";
  results: readonly DocsSearchResult[];
};

/**
 * Pure reducer from (index status, query, results) to the rendered phase.
 * Empty query always means idle — even while the index loads or after a
 * failure clears.
 */
export function deriveView(input: {
  status: DocsSearchStatus;
  query: string;
  results: readonly DocsSearchResult[];
}): DocsSearchView {
  if (input.status === "failed") return { phase: "failed", results: [] };
  if (input.query.trim() === "") return { phase: "idle", results: [] };
  if (input.status === "loading") return { phase: "querying", results: [] };
  return { phase: "results", results: input.results };
}

const PILLAR_ORDER = ["overview", "reference", "concepts", "tutorials"];

const PILLAR_LABELS: Record<string, string> = {
  overview: "Overview",
  reference: "Reference",
  concepts: "Concepts",
  tutorials: "Tutorials",
};

function pillarOf(url: string): string {
  if (url === "/docs") return "overview";
  const segment = url.replace(/^\/docs\//, "").split("/")[0] ?? "";
  return segment === "" ? "overview" : segment;
}

/** Groups page entries into pillar groups for the page list / fallback nav. */
export function groupDocsPages(entries: readonly DocsIndexEntry[]): {
  pillar: string;
  label: string;
  pages: { id: string; title: string; url: string }[];
}[] {
  const byPillar = new Map<string, { id: string; title: string; url: string }[]>();
  for (const entry of entries) {
    const pillar = pillarOf(entry.url);
    const pages = byPillar.get(pillar) ?? [];
    pages.push({ id: entry.id, title: entry.title, url: entry.url });
    byPillar.set(pillar, pages);
  }
  const pillars = [...byPillar.keys()].sort(
    (a, b) =>
      (PILLAR_ORDER.indexOf(a) + 1 || PILLAR_ORDER.length + 1) -
        (PILLAR_ORDER.indexOf(b) + 1 || PILLAR_ORDER.length + 1) ||
      a.localeCompare(b),
  );
  return pillars.map((pillar) => ({
    pillar,
    label: PILLAR_LABELS[pillar] ?? pillar.charAt(0).toUpperCase() + pillar.slice(1),
    pages: byPillar.get(pillar) ?? [],
  }));
}
