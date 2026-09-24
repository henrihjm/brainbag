import type { ActivityType } from "../events/learning-event";
import type { Metric } from "./aggregations";

/** Human names for the activity types, for chart legends and tables. */
export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  conversation: "Conversations",
  prompt: "Prompts",
  codeSession: "Code sessions",
  agentRun: "Agent runs",
};

/** Names for the metric switch, keyed by metric. */
export const METRIC_LABELS: Record<Metric, string> = {
  events: "Event count",
  activeTime: "Active time",
};

const numberFormat = new Intl.NumberFormat("en-US");

/** Count in the metric's native unit with its noun. */
export function formatMetricTotal(value: number, metric: Metric): string {
  if (metric === "activeTime") return formatDuration(value);
  return `${numberFormat.format(value)} interaction${
    value === 1 ? "" : "s"
  }`;
}

/**
 * Milliseconds → "5h 20m" / "46m" / "0m". Sub-minute values round to the
 * nearest minute — the dashboard's granularity for active time.
 */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

/** Share 0..1 → percent for the ranked bars, e.g. 0.413 → "41%". */
export function formatShare(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/**
 * Compact axis ticks — full precision stays in tooltips and bar labels.
 * Hours with one decimal above an hour, rounded minutes below.
 */
export function formatAxisTick(value: number, metric: Metric): string {
  if (metric === "activeTime") {
    const minutes = value / 60_000;
    if (minutes >= 60) {
      return `${Math.round((minutes / 60) * 10) / 10}h`;
    }
    return `${Math.round(minutes)}m`;
  }
  return numberFormat.format(value);
}

const UTC_SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Week-start ISO date → short UTC label for chart ticks, "Sep 21". */
export function formatWeekLabel(weekStart: string): string {
  const date = new Date(`${weekStart}T00:00:00.000Z`);
  return `${UTC_SHORT_MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}
