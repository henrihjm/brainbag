import Link from "next/link";
import { getStore, getStoreRoot } from "@/lib/store-root";
import { probeStorePresence } from "@/lib/server/store-presence";
import { attempt } from "@/lib/server/attempt";
import { deriveFacets } from "@/lib/ui/facets";
import { FilterBar, type NotesFilter } from "@/components/notes/FilterBar";
import { NoteList } from "@/components/notes/NoteList";
import { NewNoteDialog } from "@/components/notes/NewNoteDialog";
import { SortSelect } from "@/components/notes/SortSelect";
import { EmptyState } from "@/components/ui/EmptyState";
import { EmptyStoreScreen, StoreMissingScreen } from "@/components/ui/StoreStates";
import { ErrorStateScreen } from "@/components/ui/ErrorState";
import type { Entity, ListOptions } from "@/lib/store";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function asSingle(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value === undefined || value === "" ? undefined : value;
}

function parseSort(params: { sortBy?: string; sortDir?: string }): Pick<ListOptions, "sortBy" | "sortDir"> {
  const sortBy = params.sortBy === "title" || params.sortBy === "type" || params.sortBy === "updatedAt" ? params.sortBy : "updatedAt";
  const sortDir = params.sortDir === "asc" || params.sortDir === "desc" ? params.sortDir : "desc";
  return { sortBy, sortDir };
}

/** Names the active filter the way the spec sketch does: "No notes match "#tag"". */
function describeFilter(filter: NotesFilter): string | null {
  if (filter.tag) return `#${filter.tag}`;
  if (filter.type) return `type: ${filter.type}`;
  if (filter.folder) return `folder: ${filter.folder}`;
  return null;
}

export default async function NotesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const filter: NotesFilter = {
    folder: asSingle(params.folder),
    type: asSingle(params.type),
    tag: asSingle(params.tag),
  };
  const sort = parseSort({ sortBy: asSingle(params.sortBy), sortDir: asSingle(params.sortDir) });
  const newDialogOpen = asSingle(params.new) === "1";

  const presence = await probeStorePresence();
  if (!presence.exists) return <StoreMissingScreen storePath={getStoreRoot()} />;

  const result = await attempt(async () => {
    const store = getStore();
    const all = await store.list();
    if (all.length === 0) return { all, filtered: null as Entity[] | null };
    const filtered = await store.list({ ...filter, ...sort });
    return { all, filtered };
  });
  if (result.error !== null) {
    return <ErrorStateScreen what="the notes" detail={result.error} />;
  }
  const { all, filtered } = result.data;
  if (filtered === null) return <EmptyStoreScreen />;

  const facets = deriveFacets(all);
  const activeDescription = describeFilter(filter);
  const hasFilters = activeDescription !== null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Notes</p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {filtered.length} of {all.length} notes
          </h1>
        </div>
        <NewNoteDialog openInitially={newDialogOpen} folders={facets.folders.map((f) => f.value)} />
      </div>

      <FilterBar facets={facets} current={filter} total={all.length} />
      <SortSelect sortBy={sort.sortBy ?? "updatedAt"} sortDir={sort.sortDir ?? "desc"} current={filter} />

      {filtered.length === 0 ? (
        <EmptyState
          eyebrow="No results"
          title={activeDescription ? `No notes match “${activeDescription}”` : "No notes yet"}
          message={activeDescription ? "Nothing in the store matches this filter." : "The store has no Markdown files."}
          action={
            hasFilters ? (
              <Link
                href="/notes"
                className="text-sm text-foreground underline underline-offset-4 hover:opacity-70"
              >
                Clear filters
              </Link>
            ) : undefined
          }
        />
      ) : (
        <NoteList entities={filtered} />
      )}
    </div>
  );
}
