"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { connectorRegistry } from "@/lib/connectors/connector-registry";
import { aggregateBySource, type Metric } from "@/lib/dashboard/aggregations";
import { formatMetricTotal } from "@/lib/dashboard/format";
import { importExportFile } from "@/lib/dashboard/import-flow";
import type {
  EventRepository,
  TimeWindow,
} from "@/lib/events/event-repository";
import { generateDemoEvents } from "@/lib/events/demo-generator";
import type { LearningEvent } from "@/lib/events/learning-event";
import { IndexedDbEventRepository } from "@/lib/events/indexeddb-repository";

import { ActivityBreakdownChart } from "./activity-breakdown-chart";
import { EmptyState } from "./empty-state";
import { MetricSwitch } from "./metric-switch";
import { SourceRanking } from "./source-ranking";
import { WeeklyTrendChart } from "./weekly-trend-chart";

/**
 * Whole-library window: the dashboard answers over everything stored so far
 * (range switching is a later slice). The bounds are plain string bounds for
 * the repository's lexicographic UTC comparison.
 */
const ALL_EVENTS: TimeWindow = {
  from: "0000-01-01T00:00:00.000Z",
  to: "9999-12-31T23:59:59.999Z",
};

function createDefaultRepository(): EventRepository | null {
  if (typeof window === "undefined") return null;
  if (!globalThis.indexedDB) return null;
  return new IndexedDbEventRepository();
}

type Status = "loading" | "error" | "empty" | "ready";

interface LearningDashboardProps {
  /** Injectable for tests; defaults to the browser's IndexedDB store. */
  repository?: EventRepository;
}

interface Notice {
  tone: "success" | "error";
  message: string;
  /** Error notices offer the file picker again — the recovery path. */
  offerImportPick?: boolean;
}

/**
 * The "where learning occurs most" page: ranked AI tools, weekly trend,
 * activity-type breakdown — all re-aggregated when the metric flips.
 */
export function LearningDashboard({ repository }: LearningDashboardProps) {
  const [status, setStatus] = useState<Status>("loading");
  const [events, setEvents] = useState<readonly LearningEvent[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [metric, setMetric] = useState<Metric>("events");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [demoPending, setDemoPending] = useState(false);
  const [importPending, setImportPending] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const store = useMemo(
    () => repository ?? createDefaultRepository(),
    [repository],
  );

  const refresh = useCallback(async (store: EventRepository) => {
    const loaded = await store.list(ALL_EVENTS);
    setEvents(loaded);
    setStatus(loaded.length === 0 ? "empty" : "ready");
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setLoadError(null);

    if (!store) {
      setStatus("error");
      setLoadError("IndexedDB is not available in this browser.");
      return;
    }

    void refresh(store).catch((cause: unknown) => {
      if (cancelled) return;
      setStatus("error");
      setLoadError(
        cause instanceof Error
          ? cause.message
          : "Failed to load your learning library.",
      );
    });

    return () => {
      cancelled = true;
    };
  }, [store, retryCount, refresh]);

  const pickImportFile = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleLoadDemoData = useCallback(async () => {
    if (!store || demoPending) return;
    setDemoPending(true);
    setNotice(null);
    try {
      const result = await store.save(generateDemoEvents());
      await refresh(store);
      setNotice({
        tone: "success",
        message: `Loaded ${formatMetricTotal(result.imported, "events")} from the demo generator${
          result.skipped > 0
            ? ` (${formatMetricTotal(result.skipped, "events")} already present)`
            : ""
        }.`,
      });
    } catch (cause) {
      setNotice({
        tone: "error",
        message:
          cause instanceof Error
            ? `Could not load demo data: ${cause.message}`
            : "Could not load demo data.",
      });
    } finally {
      setDemoPending(false);
    }
  }, [store, demoPending, refresh]);

  const handleImportFile = useCallback(
    async (file: File) => {
      if (!store || importPending) return;
      setImportPending(true);
      setNotice(null);
      try {
        const text = await file.text();
        const outcome = await importExportFile({
          file: { name: file.name, text },
          registry: connectorRegistry,
          repository: store,
        });

        if (outcome.kind === "imported") {
          await refresh(store);
          setNotice({
            tone: "success",
            message: `Imported ${formatMetricTotal(outcome.imported, "events")} from ${outcome.displayName} (${outcome.skipped} already present).`,
          });
        } else if (outcome.kind === "unsupported") {
          setNotice({
            tone: "error",
            offerImportPick: true,
            message: `Import failed — ${outcome.fileName}: the file's shape didn't match a supported AI-export format. Nothing was written to your library.`,
          });
        } else {
          setNotice({
            tone: "error",
            offerImportPick: true,
            message: `Import failed — ${outcome.fileName}: ${outcome.reason}. Nothing was written to your library.`,
          });
        }
      } finally {
        setImportPending(false);
      }
    },
    [store, importPending, refresh],
  );

  const shares = useMemo(
    () => aggregateBySource(events, metric),
    [events, metric],
  );

  return (
    <section aria-label="Where learning occurs most" className="px-8 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Where learning occurs most
          </h1>
          <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
            Your interactions with AI tools, ranked by where they concentrate.
          </p>
        </div>
        {status === "ready" ? (
          <MetricSwitch metric={metric} onChange={setMetric} />
        ) : null}
      </div>

      {notice ? (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`mt-6 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm ${
            notice.tone === "error"
              ? "border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
              : "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
          }`}
        >
          <span className="max-w-xl">{notice.message}</span>
          {notice.offerImportPick ? (
            <button
              type="button"
              onClick={pickImportFile}
              className="font-medium underline underline-offset-2"
            >
              Choose another file
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="ml-auto opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      ) : null}

      <div className="mt-10 space-y-12">
        {status === "loading" ? (
          <p role="status" className="text-sm text-neutral-500">
            Loading your learning library…
          </p>
        ) : null}

        {status === "error" ? (
          <div role="alert" className="max-w-md">
            <h2 className="font-medium">Your library could not be loaded</h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              {loadError}
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="mt-3 rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
            >
              Try again
            </button>
          </div>
        ) : null}

        {status === "empty" ? (
          <EmptyState
            onLoadDemoData={handleLoadDemoData}
            onImportPick={pickImportFile}
            pending={demoPending || importPending}
          />
        ) : null}

        {status === "ready" ? (
          <>
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                By AI tool
              </h2>
              <div className="mt-4">
                <SourceRanking shares={shares} metric={metric} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                Over time · weekly
              </h2>
              <div className="mt-4">
                <WeeklyTrendChart events={events} metric={metric} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                By activity type
              </h2>
              <div className="mt-4">
                <ActivityBreakdownChart events={events} metric={metric} />
              </div>
            </div>
          </>
        ) : null}
      </div>

      {/* Hidden picker: both the empty state and error notices open it. */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void handleImportFile(file);
        }}
      />
    </section>
  );
}
