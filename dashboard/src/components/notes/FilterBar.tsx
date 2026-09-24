import Link from "next/link";
import { TagChip } from "@/components/ui/TagChip";
import type { Facets } from "@/lib/ui/facets";

/**
 * Presentational filter rail: the server page computes every href (merging
 * current filters), so this component has no router hooks and stays trivially
 * testable. Clicking an active filter clears it; filters combine (AND).
 */
export type NotesFilter = { folder?: string; type?: string; tag?: string };

function notesUrl(current: NotesFilter, patch: NotesFilter): string {
  const next = { ...current, ...patch };
  const params = new URLSearchParams();
  if (next.folder) params.set("folder", next.folder);
  if (next.type) params.set("type", next.type);
  if (next.tag) params.set("tag", next.tag);
  const qs = params.toString();
  return qs ? `/notes?${qs}` : "/notes";
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={`font-mono text-[11px] uppercase tracking-widest transition-colors ${
        active ? "text-foreground underline underline-offset-4" : "text-muted hover:text-foreground"
      }`}
    >
      {children}
    </Link>
  );
}

export function FilterBar({
  facets,
  current,
  total,
}: {
  facets: Facets;
  current: NotesFilter;
  total: number;
}) {
  return (
    <div className="flex flex-col gap-4 rounded-md border border-hairline p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-20 font-mono text-[11px] uppercase tracking-widest text-muted">Folders</span>
        <FilterLink href={notesUrl(current, { folder: undefined })} active={!current.folder}>
          All ({total})
        </FilterLink>
        {facets.folders.map((f) => (
          <FilterLink
            key={f.value}
            href={notesUrl(current, { folder: current.folder === f.value ? undefined : f.value })}
            active={current.folder === f.value}
          >
            {f.value} ({f.count})
          </FilterLink>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="w-20 font-mono text-[11px] uppercase tracking-widest text-muted">Types</span>
        <FilterLink href={notesUrl(current, { type: undefined })} active={!current.type}>
          All
        </FilterLink>
        {facets.types.map((t) => (
          <FilterLink
            key={t.value}
            href={notesUrl(current, { type: current.type === t.value ? undefined : t.value })}
            active={current.type === t.value}
          >
            {t.value} ({t.count})
          </FilterLink>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 w-20 font-mono text-[11px] uppercase tracking-widest text-muted">Tags</span>
        {facets.tags.map((t) => (
          <TagChip
            key={t.value}
            tag={t.value}
            count={t.count}
            active={current.tag === t.value}
            href={current.tag === t.value ? notesUrl(current, { tag: undefined }) : undefined}
          />
        ))}
      </div>
    </div>
  );
}
