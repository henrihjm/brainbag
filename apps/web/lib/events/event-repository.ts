// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { LearningEventSchema, type LearningEvent } from "./learning-event";

/**
 * Half-open [from, to) range in UTC ISO. `to` is exclusive so adjacent
 * windows (7d, then 30d) tile without double-counting boundary events.
 */
export interface TimeWindow {
  from: string;
  to: string;
}

export interface SaveResult {
  /** Events written to the store. */
  imported: number;
  /** Events dropped because their dedupe id already existed. */
  skipped: number;
}

/**
 * Storage is swappable: IndexedDB in the browser (v1), in-memory for tests,
 * a server store later — UI code never changes.
 *
 * `save` is idempotent: re-importing events already stored (by dedupe id)
 * writes nothing and counts them as skipped.
 */
export interface EventRepository {
  /** Validates the whole batch first; an invalid batch writes nothing. */
  save(events: LearningEvent[]): Promise<SaveResult>;
  /** Events within the window, chronological (ties broken by id). */
  list(window: TimeWindow): Promise<LearningEvent[]>;
  count(): Promise<number>;
  /** Removes one event by id; resolves false when it was not stored. */
  delete(id: string): Promise<boolean>;
  /** Drops every event — the demo-data reset path. */
  clear(): Promise<void>;
}

/** Raised by save before anything is written; the store stays untouched. */
export class EventValidationError extends Error {
  constructor(index: number, issues: string) {
    super(`Learning event at index ${index} failed validation: ${issues}`);
    this.name = "EventValidationError";
  }
}

/**
 * Validate a batch up front and return the parsed normal form. Accepts
 * `unknown` on purpose: the runtime schema is the boundary that keeps
 * importer output from ever reaching the store malformed.
 */
export function validateBatch(events: readonly unknown[]): LearningEvent[] {
  return events.map((event, index) => {
    const result = LearningEventSchema.safeParse(event);
    if (!result.success) {
      const issues = result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      throw new EventValidationError(index, issues);
    }
    return result.data;
  });
}

/**
 * Given ids already stored and a validated batch, decide what to insert.
 * In-batch duplicates beyond the first occurrence count as skipped, so a
 * single save of a double-fed batch stays balanced (imported + skipped
 * always equals the batch size).
 */
export function planBatch(
  existingIds: ReadonlySet<string>,
  events: readonly LearningEvent[],
): { inserts: LearningEvent[]; imported: number; skipped: number } {
  const inserts: LearningEvent[] = [];
  const seenInBatch = new Set<string>();
  let skipped = 0;
  for (const event of events) {
    if (existingIds.has(event.id) || seenInBatch.has(event.id)) {
      skipped += 1;
      continue;
    }
    seenInBatch.add(event.id);
    inserts.push(event);
  }
  return { inserts, imported: inserts.length, skipped };
}

/** Deterministic read order: chronological, ties broken by id. */
export function compareEvents(a: LearningEvent, b: LearningEvent): number {
  if (a.occurredAt !== b.occurredAt) {
    return a.occurredAt < b.occurredAt ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}
