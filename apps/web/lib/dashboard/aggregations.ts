import {
  ACTIVITY_TYPES,
  type ActivityType,
  type LearningEvent,
} from "../events/learning-event";

/**
 * Unit the whole dashboard ranks by. Event count is the product's default
 * answer; active time is the toggle. Pure math — no storage, no React.
 */
export type Metric = "events" | "activeTime";

/** Display order for the metric switch. */
export const METRICS: readonly Metric[] = ["events", "activeTime"] as const;

/** The value one event contributes under the chosen metric. */
export function metricValue(event: LearningEvent, metric: Metric): number {
  return metric === "activeTime" ? event.activeMs : 1;
}

/**
 * Deterministic name ordering for tie-breaks — code-unit order, stable in
 * every environment (locale collation would differ between Node and browser).
 */
export function compareByName(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/** Sum per source, ranked descending; ties break alphabetically. */
function rankedSourceTotals(
  events: readonly LearningEvent[],
  metric: Metric,
): Array<[source: string, total: number]> {
  const totals = new Map<string, number>();
  for (const event of events) {
    totals.set(
      event.sourceTool,
      (totals.get(event.sourceTool) ?? 0) + metricValue(event, metric),
    );
  }
  return [...totals.entries()].sort(([sourceA, totalA], [sourceB, totalB]) => {
    if (totalA !== totalB) return totalB - totalA;
    return compareByName(sourceA, sourceB);
  });
}

/** One source's slice of the learning window. */
export interface SourceShare {
  source: string;
  /** Sum in the metric's unit: interactions for "events", milliseconds for "activeTime". */
  total: number;
  /** 0..1 of the window total. Shares sum to 1 when the window is non-empty. */
  share: number;
  /** 1 = the AI tool where learning concentrates most. */
  rank: number;
}

/**
 * The headline answer: share of learning per AI tool, ranked.
 * An empty window returns an empty list — never NaN shares.
 */
export function aggregateBySource(
  events: readonly LearningEvent[],
  metric: Metric,
): SourceShare[] {
  const ranked = rankedSourceTotals(events, metric);
  const windowTotal = ranked.reduce((sum, [, total]) => sum + total, 0);
  return ranked.map(([source, total], index) => ({
    source,
    total,
    share: windowTotal === 0 ? 0 : total / windowTotal,
    rank: index + 1,
  }));
}

const MS_PER_DAY = 86_400_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

/**
 * The UTC Monday that starts the week containing `iso`. Weeks are UTC so
 * buckets are deterministic regardless of the viewer's timezone.
 */
export function utcWeekStart(iso: string): string {
  const ms = Date.parse(iso);
  const dayStart = Math.floor(ms / MS_PER_DAY) * MS_PER_DAY;
  const offsetToMonday = (new Date(dayStart).getUTCDay() + 6) % 7;
  return new Date(dayStart - offsetToMonday * MS_PER_DAY)
    .toISOString()
    .slice(0, 10);
}

/** One week of learning activity, stacked by source. */
export interface WeekBucket {
  /** UTC Monday starting the week, ISO date "YYYY-MM-DD". */
  weekStart: string;
  /** Sum in the metric's unit across the whole week. */
  total: number;
  /** Stacked-by-source values; every source seen anywhere is present (0 when silent). */
  bySource: Record<string, number>;
}

/**
 * Weekly buckets for the over-time view, zero-filled on empty weeks between
 * the first and last event so the chart never shows false gaps. Empty
 * input returns an empty series.
 */
export function aggregateByWeek(
  events: readonly LearningEvent[],
  metric: Metric,
): WeekBucket[] {
  if (events.length === 0) return [];

  const buckets = new Map<string, Map<string, number>>();
  for (const event of events) {
    const week = utcWeekStart(event.occurredAt);
    let sources = buckets.get(week);
    if (!sources) {
      sources = new Map();
      buckets.set(week, sources);
    }
    sources.set(
      event.sourceTool,
      (sources.get(event.sourceTool) ?? 0) + metricValue(event, metric),
    );
  }

  const weekStarts = [...buckets.keys()].sort();
  const firstWeek = Date.parse(`${weekStarts[0]}T00:00:00.000Z`);
  const lastWeek = Date.parse(
    `${weekStarts[weekStarts.length - 1]}T00:00:00.000Z`,
  );
  const sources = [...new Set(events.map((event) => event.sourceTool))].sort(
    compareByName,
  );

  const series: WeekBucket[] = [];
  for (let ms = firstWeek; ms <= lastWeek; ms += MS_PER_WEEK) {
    const weekStart = new Date(ms).toISOString().slice(0, 10);
    const seen = buckets.get(weekStart);
    const bySource: Record<string, number> = {};
    let total = 0;
    for (const source of sources) {
      const value = seen?.get(source) ?? 0;
      bySource[source] = value;
      total += value;
    }
    series.push({ weekStart, total, bySource });
  }
  return series;
}

/** One activity type's slice of a source's learning. */
export interface ActivitySlice {
  activityType: ActivityType;
  /** Sum in the metric's unit. */
  total: number;
  /** 0..1 within the source; slices sum to 1 for a non-empty source. */
  share: number;
}

/** One source's mix of interaction types (conversation, prompt, …). */
export interface SourceActivityMix {
  source: string;
  /** Every activity type, zero-filled, in schema order. */
  slices: ActivitySlice[];
}

/**
 * Activity-type breakdown per source for the drill-down chart. Sources
 * ordered exactly like {@link aggregateBySource} so the two views agree.
 */
export function aggregateActivityBySource(
  events: readonly LearningEvent[],
  metric: Metric,
): SourceActivityMix[] {
  const ranked = rankedSourceTotals(events, metric);
  return ranked.map(([source, sourceTotal]) => {
    const perType = new Map<ActivityType, number>();
    for (const event of events) {
      if (event.sourceTool !== source) continue;
      perType.set(
        event.activityType,
        (perType.get(event.activityType) ?? 0) + metricValue(event, metric),
      );
    }
    const slices = ACTIVITY_TYPES.map((activityType) => {
      const total = perType.get(activityType) ?? 0;
      return {
        activityType,
        total,
        share: sourceTotal === 0 ? 0 : total / sourceTotal,
      };
    });
    return { source, slices };
  });
}
