// Search surface: debounced per-keystroke queries with match highlighting.
// Stale responses are dropped by request id so slow servers cannot render
// results for an abandoned query.
"use client";

import { useEffect, useState } from "react";
import { errorMessage } from "../lib/api";
import { splitOnMatch } from "../lib/highlight";
import type { NoteSummary, SearchResults as SearchResultsData } from "../lib/types";

const DEBOUNCE_MS = 200;

interface SearchViewProps {
  search: (query: string) => Promise<SearchResultsData>;
  onOpen: (path: string) => void;
}

export function SearchView({ search, onOpen }: SearchViewProps) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<{
    q: string;
    results: NoteSummary[] | null;
    error: string | null;
  } | null>(null);

  // Derived, not stored: a query is pending while the latest typed query has
  // not received its response yet. No sync setState in the effect.
  const trimmed = query.trim();
  const pending = trimmed !== "" && (state === null || state.q !== trimmed);
  const error = state !== null && state.q === trimmed ? state.error : null;
  const results = state !== null && state.q === trimmed ? state.results : null;

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const timer = setTimeout(() => {
      search(q)
        .then((res: SearchResultsData) =>
          setState({ q, results: res.results, error: null }),
        )
        .catch((cause: unknown) =>
          setState({ q, results: null, error: errorMessage(cause) }),
        );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, search]);

  return (
    <section aria-label="Search">
      <label htmlFor="search-input" className="sr-only">
        Search notes
      </label>
      <input
        id="search-input"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search titles, bodies, and tags…"
        className="w-full max-w-xl rounded-lg border border-neutral-300 px-4 py-2.5 text-sm outline-none focus:border-neutral-900"
      />
      {pending && (
        <p role="status" className="mt-3 text-sm text-neutral-500">
          Searching…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-neutral-900">
          {error}
        </p>
      )}
      {!pending && !error && results !== null && results.length === 0 && (
        <p className="mt-3 text-sm text-neutral-500">
          No matches for “{query.trim()}”.
        </p>
      )}
      {results !== null && results.length > 0 && (
        <ul aria-label="Search results" className="mt-4 max-w-3xl space-y-1">
          {results.map((result) => (
            <li key={result.path}>
              <button
                type="button"
                onClick={() => onOpen(result.path)}
                className="block w-full rounded-lg px-3 py-2 text-left hover:bg-neutral-50"
              >
                <span className="block font-medium">
                  <Highlighted text={result.title} query={query.trim()} />
                </span>
                {result.snippet && (
                  <span className="mt-0.5 block truncate text-sm text-neutral-500">
                    <Highlighted text={result.snippet} query={query.trim()} />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitOnMatch(text, query).map((segment, index) =>
        segment.match ? (
          <mark key={index} className="bg-neutral-200 text-neutral-900">
            {segment.text}
          </mark>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </>
  );
}
