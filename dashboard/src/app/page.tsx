import Link from "next/link";
import { getStore, getStoreRoot } from "@/lib/store-root";
import { probeStorePresence } from "@/lib/server/store-presence";
import { deriveFacets, findOrphanPaths } from "@/lib/ui/facets";
import { formatTimestamp } from "@/lib/ui/format";
import { noteHref } from "@/lib/note-path";
import { TagChip } from "@/components/ui/TagChip";
import { EmptyStoreScreen, StoreMissingScreen } from "@/components/ui/StoreStates";
import { ErrorStateScreen } from "@/components/ui/ErrorState";
import { SyncStatusBadge } from "@/components/ui/SyncStatusBadge";
import type { Entity, GraphData, HealthReport } from "@/lib/store";

export const dynamic = "force-dynamic";

function StatCell({ label, value, href }: { label: string; value: string | number; href?: string }) {
  const body = (
    <>
      <p className="font-mono text-[11px] uppercase tracking-widest text-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">{value}</p>
    </>
  );
  return href ? (
    <Link href={href} className="rounded-md border border-hairline p-5 transition-colors hover:bg-neutral-50">
      {body}
    </Link>
  ) : (
    <div className="rounded-md border border-hairline p-5">{body}</div>
  );
}

function HealthChip({ label, count }: { label: string; count: number }) {
  return (
    <Link
      href="/health"
      className={`inline-flex h-7 items-center gap-2 rounded-full border border-hairline px-3 font-mono text-[11px] uppercase tracking-widest transition-colors hover:bg-neutral-50 ${
        count > 0 ? "text-foreground" : "text-muted"
      }`}
    >
      <span aria-hidden className={`inline-block h-1.5 w-1.5 rounded-full ${count > 0 ? "bg-foreground" : "bg-neutral-300"}`} />
      {label} {count}
    </Link>
  );
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="font-mono text-[11px] uppercase tracking-widest text-muted">{children}</h2>;
}

export default async function OverviewPage() {
  const storePath = getStoreRoot();
  let presence: Awaited<ReturnType<typeof probeStorePresence>>;
  try {
    presence = await probeStorePresence();
  } catch (e) {
    return <ErrorStateScreen what="the store" detail={e instanceof Error ? e.message : undefined} />;
  }
  if (!presence.exists) return <StoreMissingScreen storePath={storePath} />;
  if (presence.noteCount === 0) return <EmptyStoreScreen />;

  let entities: Entity[];
  let graph: GraphData;
  let health: HealthReport;
  try {
    const store = getStore();
    [entities, graph, health] = await Promise.all([store.list(), store.graph(), store.health()]);
  } catch (e) {
    return <ErrorStateScreen what="the store" detail={e instanceof Error ? e.message : undefined} />;
  }

  const facets = deriveFacets(entities);
  const orphanPaths = findOrphanPaths(graph);
  const recent = entities.slice(0, 5);

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-1">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Overview</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">What the memory layer knows</h1>
        <div className="mt-2">
          <SyncStatusBadge sync={health.sync} />
          <p className="mt-1 font-mono text-xs text-muted">{storePath}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCell label="Notes" value={entities.length} href="/notes" />
        <StatCell label="Relations" value={graph.edges.length} href="/graph" />
        <StatCell label="Orphaned" value={orphanPaths.length} href="/notes" />
        <StatCell label="Entity types" value={facets.types.length} href="/notes" />
      </div>

      <div className="flex flex-col gap-3">
        <SectionHeading>Health</SectionHeading>
        <div className="flex flex-wrap items-center gap-2">
          <HealthChip label="Parse errors" count={health.parseErrors.length} />
          <HealthChip label="Dangling relations" count={health.danglingRelations.length} />
          <HealthChip label="Permalink collisions" count={health.permalinkCollisions.length} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-10 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <SectionHeading>Entity types</SectionHeading>
          <ul className="flex flex-col">
            {facets.types.map((t) => (
              <li key={t.value} className="flex items-center justify-between border-b border-hairline py-2 text-sm last:border-none">
                <Link href={`/notes?type=${encodeURIComponent(t.value)}`} className="text-foreground hover:underline underline-offset-4">
                  {t.value}
                </Link>
                <span className="text-muted">{t.count}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeading>Tags</SectionHeading>
          <div className="flex flex-wrap gap-2">
            {facets.tags.map((t) => (
              <TagChip key={t.value} tag={t.value} count={t.count} />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <SectionHeading>Recently updated</SectionHeading>
        <ul className="flex flex-col">
          {recent.map((entity) => (
            <li key={entity.path} className="flex items-center justify-between border-b border-hairline py-2 text-sm last:border-none">
              <Link href={noteHref(entity.path)} className="text-foreground hover:underline underline-offset-4">
                {entity.title}
              </Link>
              <span className="font-mono text-xs text-muted">{formatTimestamp(entity.updatedAt)}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
