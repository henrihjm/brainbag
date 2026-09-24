// Timeline surface: notes bucketed by day (recent week) and by calendar week
// (older), newest first. Bucketing is pure — see lib/timeline.ts.
"use client";

import { bucketTimeline } from "../lib/timeline";
import type { TimelineNote } from "../lib/types";

interface TimelineListProps {
  notes: TimelineNote[];
  onOpen: (path: string) => void;
  /** Injected clock (testing); defaults to now. */
  now?: Date;
}

export function TimelineList({ notes, onOpen, now }: TimelineListProps) {
  const buckets = bucketTimeline(notes, now ?? new Date());

  if (buckets.length === 0) {
    return <p className="text-sm text-neutral-500">Nothing on the timeline yet.</p>;
  }

  return (
    <div className="space-y-8">
      {buckets.map((bucket) => (
        <section key={bucket.label} aria-label={bucket.label}>
          <h3 className="text-sm font-semibold text-neutral-700">
            {bucket.label}{" "}
            <span className="font-normal text-neutral-500">({bucket.notes.length})</span>
          </h3>
          <ul className="mt-2 divide-y divide-neutral-100 rounded-xl border border-neutral-200">
            {bucket.notes.map((note) => (
              <li key={note.path}>
                <button
                  type="button"
                  onClick={() => onOpen(note.path)}
                  className="block w-full px-4 py-2.5 text-left text-sm hover:bg-neutral-50"
                >
                  {note.title}
                  <span className="ml-2 font-mono text-xs text-neutral-500">{note.path}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
