"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type MiniSearch from "minisearch";

import { DocsPageList } from "./docs/page-list";
import { DocsSearchBox } from "./docs/search-box";
import type { DocsSearchResult } from "./docs/search-box";
import {
  createDocsSearch,
  deriveView,
  DOCS_INDEX_URL,
  groupDocsPages,
  searchDocs,
  type DocsSearchStatus,
  type SearchableDoc,
} from "@/lib/docs-search";
import type { DocsIndexEntry } from "@/lib/docs-index";

/**
 * Client container for docs search — owns the MiniSearch index lifecycle.
 *
 * Fetches the build-time index from /docs/search-index.json once, then
 * searches synchronously per keystroke. The page list below the box is the
 * always-visible fallback: on failed index load the alert points at it and
 * it stays — never a blank screen.
 */
export function DocsSearch({ entries }: { entries: readonly DocsIndexEntry[] }) {
  const [status, setStatus] = useState<DocsSearchStatus>("loading");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DocsSearchResult[]>([]);
  const indexRef = useRef<MiniSearch<SearchableDoc> | null>(null);
  const statusRef = useRef<DocsSearchStatus>("loading");
  const queryRef = useRef("");

  useEffect(() => {
    let cancelled = false;
    fetch(DOCS_INDEX_URL)
      .then(async (response) => {
        if (!response.ok) throw new Error(`docs index ${response.status}`);
        return (await response.json()) as DocsIndexEntry[];
      })
      .then((indexEntries) => {
        if (cancelled) return;
        indexRef.current = createDocsSearch(indexEntries);
        statusRef.current = "ready";
        setStatus("ready");
        // A query typed while the index was loading gets its results now.
        const pending = queryRef.current;
        if (pending.trim() !== "" && indexRef.current) {
          setResults(searchDocs(indexRef.current, pending));
        }
      })
      .catch(() => {
        if (cancelled) return;
        statusRef.current = "failed";
        setStatus("failed");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const onQueryChange = useCallback((nextQuery: string) => {
    setQuery(nextQuery);
    queryRef.current = nextQuery;
    const index = indexRef.current;
    if (nextQuery.trim() === "" || statusRef.current !== "ready" || !index) {
      setResults([]);
      return;
    }
    setResults(searchDocs(index, nextQuery));
  }, []);

  const view = deriveView({ status, query, results });
  const showPageList = !(view.phase === "results" && view.results.length > 0);

  return (
    <div>
      <DocsSearchBox
        query={query}
        phase={view.phase}
        results={view.results}
        onQueryChange={onQueryChange}
      />
      {showPageList ? <DocsPageList groups={groupDocsPages(entries)} /> : null}
    </div>
  );
}
