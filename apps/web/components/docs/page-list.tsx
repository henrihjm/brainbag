import Link from "next/link";

/**
 * Presentational docs page list — fully props-driven.
 *
 * Renders the suite as pillar groups and doubles as the failed-index
 * fallback surface: when search cannot load, this list is what the reader
 * sees instead — never a blank screen.
 */

export type DocsPageListEntry = {
  /** Stable identifier — the docs URL the entry points at. */
  id: string;
  title: string;
  url: string;
};

export type DocsPageListGroup = {
  /** Pillar key, e.g. "reference". */
  pillar: string;
  /** Display label, e.g. "Reference". */
  label: string;
  pages: readonly DocsPageListEntry[];
};

export type DocsPageListProps = {
  groups: readonly DocsPageListGroup[];
  /** Docs URL of the page being viewed, highlighted when it matches. */
  currentUrl?: string;
};

export function DocsPageList({ groups, currentUrl }: DocsPageListProps) {
  return (
    <nav aria-label="Documentation pages">
      {groups.map((group) => (
        <section key={group.pillar} className="mb-5 last:mb-0">
          <h2 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            {group.label}
          </h2>
          <ul className="space-y-0.5">
            {group.pages.map((page) => (
              <li key={page.id}>
                <Link
                  href={page.url}
                  aria-current={page.url === currentUrl ? "page" : undefined}
                  className={
                    page.url === currentUrl
                      ? "block rounded-md px-2 py-1 text-sm font-semibold text-neutral-900 dark:text-neutral-50"
                      : "block rounded-md px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                  }
                >
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}
