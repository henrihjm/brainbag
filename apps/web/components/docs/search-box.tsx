import Link from "next/link";

/**
 * Presentational docs search UI — fully props-driven.
 *
 * No index loading, no fetching, no searching happens here: the container
 * (`components/docs-search.tsx`) owns the MiniSearch index and reduces the
 * four observable states (idle | querying | results | failed) into props.
 */

export type DocsSearchPhase = "idle" | "querying" | "results" | "failed";

export type DocsSearchResult = {
  /** Stable identifier — the docs URL the result points at. */
  id: string;
  title: string;
  url: string;
};

export type DocsSearchBoxProps = {
  query: string;
  phase: DocsSearchPhase;
  results: readonly DocsSearchResult[];
  onQueryChange: (query: string) => void;
};

export function DocsSearchBox({
  query,
  phase,
  results,
  onQueryChange,
}: DocsSearchBoxProps) {
  const showResults =
    phase === "results" && query.trim() !== "" && results.length > 0;
  const showEmpty =
    phase === "results" && query.trim() !== "" && results.length === 0;

  return (
    <div>
      <label className="block">
        <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          Search docs
        </span>
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search the docs…"
          aria-label="Search the docs"
          className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none placeholder:text-neutral-400 focus:border-neutral-500 dark:border-neutral-700 dark:bg-neutral-900 dark:placeholder:text-neutral-500"
        />
      </label>

      {phase === "querying" ? (
        <p role="status" className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
          Loading search…
        </p>
      ) : null}

      {showResults ? (
        <ul className="mt-3 space-y-1">
          {results.map((result) => (
            <li key={result.id}>
              <Link
                href={result.url}
                className="block rounded-md px-2 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <span className="block font-medium">{result.title}</span>
                <span className="block text-xs text-neutral-500 dark:text-neutral-400">
                  {result.url}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {showEmpty ? (
        <p role="status" className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
          No matches for “{query.trim()}”.
        </p>
      ) : null}

      {phase === "failed" ? (
        <p role="alert" className="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
          Search is unavailable right now — browse the page list instead.
        </p>
      ) : null}
    </div>
  );
}
