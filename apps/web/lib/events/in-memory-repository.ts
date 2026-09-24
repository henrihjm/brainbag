// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type {
  EventRepository,
  SaveResult,
  TimeWindow,
} from "./event-repository";
import { compareEvents, planBatch, validateBatch } from "./event-repository";
import type { LearningEvent } from "./learning-event";

/**
 * In-memory EventRepository — the test double. Same save semantics as the
 * IndexedDB store: validate the batch, dedupe on id, deterministic order.
 */
export class InMemoryEventRepository implements EventRepository {
  private readonly events = new Map<string, LearningEvent>();

  async save(events: LearningEvent[]): Promise<SaveResult> {
    const validated = validateBatch(events);
    const { inserts, imported, skipped } = planBatch(
      new Set(this.events.keys()),
      validated,
    );
    for (const event of inserts) {
      this.events.set(event.id, event);
    }
    return { imported, skipped };
  }

  async list(window: TimeWindow): Promise<LearningEvent[]> {
    return [...this.events.values()]
      .filter(
        (event) =>
          event.occurredAt >= window.from && event.occurredAt < window.to,
      )
      .sort(compareEvents);
  }

  async count(): Promise<number> {
    return this.events.size;
  }

  async delete(id: string): Promise<boolean> {
    return this.events.delete(id);
  }

  async clear(): Promise<void> {
    this.events.clear();
  }
}
