// Pure timeline bucketing: notes grouped by day for the recent week, then by
// calendar week. Deterministic on an injected `now` so it is fully unit-testable.
import type { TimelineNote } from "./types";

export interface TimelineBucket {
  label: string;
  kind: "day" | "week";
  notes: TimelineNote[];
}

const DAY_MS = 86_400_000;
/** Labels for the last 7 days, index 0 = today. */
const DAY_LABELS = ["Today", "Yesterday"] as const;

/** Effective timestamp of a note: created when known, else mtime. */
export function noteTimestamp(note: TimelineNote): number {
  return note.created ?? note.mtime;
}

/** Start (Monday 00:00 local) of the week containing `date`. */
export function startOfWeek(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const day = (start.getDay() + 6) % 7; // Monday = 0
  start.setDate(start.getDate() - day);
  return start;
}

function formatDayLabel(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatWeekLabel(weekStart: Date): string {
  return `Week of ${weekStart.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  })}`;
}

/**
 * Bucket notes into day buckets for the last 7 days and week buckets for
 * everything older, newest first. Notes without a usable timestamp land in
 * "Earlier".
 */
export function bucketTimeline(notes: TimelineNote[], now: Date): TimelineBucket[] {
  const dayBuckets = new Map<string, TimelineBucket>();
  const weekBuckets = new Map<string, TimelineBucket>();
  const undated: TimelineNote[] = [];

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  for (const note of notes) {
    const ts = noteTimestamp(note);
    if (!ts) {
      undated.push(note);
      continue;
    }
    const date = new Date(ts);
    const dayStart = new Date(date);
    dayStart.setHours(0, 0, 0, 0);

    const daysAgo = Math.round((today.getTime() - dayStart.getTime()) / DAY_MS);
    if (daysAgo < 7) {
      const label = daysAgo <= 1 ? DAY_LABELS[daysAgo] : formatDayLabel(dayStart);
      pushTo(dayBuckets, "day", label, [note]);
      continue;
    }

    const weekStart = startOfWeek(date);
    pushTo(weekBuckets, "week", formatWeekLabel(weekStart), [note]);
  }

  const buckets = [...dayBuckets.values(), ...weekBuckets.values()];
  if (undated.length > 0) {
    buckets.push({ label: "Earlier", kind: "week", notes: undated });
  }
  for (const bucket of buckets) {
    bucket.notes.sort((a, b) => noteTimestamp(b) - noteTimestamp(a));
  }
  return buckets;
}

function pushTo(
  map: Map<string, TimelineBucket>,
  kind: "day" | "week",
  label: string,
  notes: TimelineNote[],
): void {
  const bucket = map.get(label) ?? { label, kind, notes: [] };
  bucket.notes.push(...notes);
  map.set(label, bucket);
}
