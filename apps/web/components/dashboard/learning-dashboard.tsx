"use client";

import { useEffect, useMemo, useState } from "react";

import { aggregateBySource, type Metric } from "@/lib/dashboard/aggregations";
import type {
  EventRepository,
  TimeWindow,
} from "@/lib/events/event-repository";
import type { LearningEvent } from "@/lib/events/learning-event";
import { IndexedDbEventRepository } from "@/lib/events/indexeddb-repository";

import { ActivityBreakdownChart } from "./activity-breakdown-chart";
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

  useEffect(() => {
    let cancelled = false;
    setStatus("loading");
    setLoadError(null);

    void (async () => {
      try {
        const store = repository ?? createDefaultRepository();
        if (!store) {
          throw new Error("IndexedDB is not available in this browser.");
        }
        const loaded = await store.list(ALL_EVENTS);
        if (cancelled) return;
        setEvents(loaded);
        setStatus(loaded.length === 0 ? "empty" : "ready");
      } catch (cause) {
        if (cancelled) return;
        setStatus("error");
        setLoadError(
          cause instanceof Error
            ? cause.message
            : "Failed to load your learning library.",
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [repository, retryCount]);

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
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            No learning events yet.
          </p>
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
    </section>
  );
}
