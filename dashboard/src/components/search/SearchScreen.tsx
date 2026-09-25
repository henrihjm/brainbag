"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { TagChip } from "@/components/ui/TagChip";
import { noteHref } from "@/lib/note-path";
import { formatTimestamp } from "@/lib/ui/format";
import { deriveFacets } from "@/lib/ui/facets";
import type { Entity, SearchResult } from "@/lib/store";

type SearchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; results: SearchResult[]; query: string }
  | { kind: "empty"; query: string; tag?: string }
  | { kind: "error"; message: string };

/** Snippet with the match span highlighted (matchStart/-End from the store). */
export function SearchSnippet({ result }: { result: SearchResult }) {
  if (result.matchStart < 0 || result.matchEnd <= result.matchStart) {
    return <p className="text-sm leading-6 text-muted">{result.snippet}</p>;
  }
  return (
    <p className="text-sm leading-6 text-muted">
      {result.snippet.slice(0, result.matchStart)}
      <mark className="bg-neutral-100 font-medium text-foreground">
        {result.snippet.slice(result.matchStart, result.matchEnd)}
      </mark>
      {result.snippet.slice(result.matchEnd)}
    </p>
  );
}

/**
 * Search (spec): substring + tag search through the store adapter's API,
 * highlighted snippets, tag facet chips, and the full state model. The query
 * is debounced; prior results stay visible while refetching.
 */
export function SearchScreen() {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const [pending, setPending] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const latestRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/entities")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`status ${r.status}`))))
      .then((body: { entities: Entity[] }) => {
        if (!cancelled) setAllTags(deriveFacets(body.entities).tags.map((t) => t.value));
      })
      .catch(() => {
        // Facet chips are optional decoration; the search itself reports errors.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runSearch = useCallback(async (q: string, tagFilter: string | null) => {
    if (q.trim() === "") {
      setState({ kind: "idle" });
      return;
    }
    latestRequest.current += 1;
    const requestId = latestRequest.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPending(true);
    try {
      const params = new URLSearchParams({ q });
      if (tagFilter) params.set("tag", tagFilter);
      const response = await fetch(`/api/search?${params.toString()}`, { signal: controller.signal });
      if (requestId !== latestRequest.current) return;
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        setState({ kind: "error", message: body?.message ?? `Search failed (status ${response.status}).` });
        return;
      }
      const body = (await response.json()) as { results: SearchResult[] };
      if (body.results.length === 0) {
        setState({ kind: "empty", query: q, tag: tagFilter ?? undefined });
      } else {
        setState({ kind: "ready", results: body.results, query: q });
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      if (requestId !== latestRequest.current) return;
      setState({ kind: "error", message: "Search failed — the server may be down." });
    } finally {
      if (requestId === latestRequest.current) setPending(false);
    }
  }, []);

  // Debounced search-as-you-type; 250ms settle.
  useEffect(() => {
    const timer = setTimeout(() => void runSearch(query, tag), 250);
    return () => clearTimeout(timer);
  }, [query, tag, runSearch]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Search</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Find it fast</h1>
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search titles, content, and tags…"
        aria-label="Search query"
        autoFocus
        className="h-11 w-full rounded-md border border-hairline bg-background px-4 text-sm text-foreground placeholder:text-neutral-400 focus:outline-none focus:ring-1 focus:ring-foreground"
      />

      {allTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-mono text-[11px] uppercase tracking-widest text-muted">Tags</span>
          {allTags.map((t) => (
            <TagChip key={t} tag={t} active={tag === t} />
          ))}
        </div>
      ) : null}

      {state.kind === "idle" ? (
        <p className="text-sm text-muted">Start typing to search across every note in the store.</p>
      ) : null}

      {state.kind === "error" ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-hairline px-8 py-20 text-center">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Error</p>
          <p className="text-sm text-foreground">{state.message}</p>
        </div>
      ) : null}

      {state.kind === "empty" ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-md border border-hairline px-8 py-20 text-center">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">No results</p>
          <h2 className="text-lg font-medium tracking-tight text-foreground">
            Nothing matches {state.tag ? `#${state.tag}` : `“${state.query}”`}
          </h2>
          <p className="max-w-md text-sm leading-6 text-muted">Try a shorter query, or clear the tag filter.</p>
          {state.tag ? (
            <button
              type="button"
              onClick={() => setTag(null)}
              className="mt-3 text-sm text-foreground underline underline-offset-4 hover:opacity-70"
            >
              Clear tag filter
            </button>
          ) : null}
        </div>
      ) : null}

      {state.kind === "ready" ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
            {state.results.length} result{state.results.length === 1 ? "" : "s"} for “{state.query}”
            {pending ? " · refreshing…" : ""}
          </p>
          <ul className="flex flex-col">
            {state.results.map((result) => (
              <li key={result.path} className="border-b border-hairline py-4 last:border-none">
                <div className="flex items-baseline justify-between gap-4">
                  <Link
                    href={noteHref(result.path)}
                    className="font-medium text-foreground underline-offset-4 hover:underline"
                  >
                    {result.title}
                  </Link>
                  <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-widest text-muted">
                    <span>{result.matchedIn}</span>
                    <span>{formatTimestamp(result.updatedAt)}</span>
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-xs text-muted">{result.folder === "" ? "/" : result.folder}</p>
                <div className="mt-2">
                  <SearchSnippet result={result} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
