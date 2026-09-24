// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// fake-indexeddb installs a spec-compliant `indexedDB` global for this test
// file, so the IndexedDB implementation runs against a real engine.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import type { EventRepository, TimeWindow } from "@/lib/events/event-repository";
import { EventValidationError } from "@/lib/events/event-repository";
import { IndexedDbEventRepository } from "@/lib/events/indexeddb-repository";
import { InMemoryEventRepository } from "@/lib/events/in-memory-repository";
import { learningEventId, type LearningEvent } from "@/lib/events/learning-event";
import { makeLearningEvent } from "@/lib/events/testing";

const WINDOW_BASE_MS = Date.UTC(2026, 8, 24, 10, 0, 0);

/** Event `offsetMinutes` after the window base, tagged for unique ids. */
const at = (offsetMinutes: number, tag: string): LearningEvent =>
  makeLearningEvent({
    id: learningEventId("ChatGPT", tag),
    nativeId: tag,
    occurredAt: new Date(WINDOW_BASE_MS + offsetMinutes * 60_000).toISOString(),
  });

const hourWindow = (fromMinutes: number, toMinutes: number): TimeWindow => ({
  from: new Date(WINDOW_BASE_MS + fromMinutes * 60_000).toISOString(),
  to: new Date(WINDOW_BASE_MS + toMinutes * 60_000).toISOString(),
});

/**
 * The contract both implementations must satisfy — written once so the
 * in-memory test double can never drift from the IndexedDB store.
 */
function defineRepositoryBehavior(makeRepository: () => EventRepository): void {
  let repo: EventRepository;
  beforeEach(() => {
    repo = makeRepository();
  });

  it("saves events and counts them", async () => {
    const result = await repo.save([at(0, "a"), at(5, "b")]);
    expect(result).toEqual({ imported: 2, skipped: 0 });
    await expect(repo.count()).resolves.toBe(2);
  });

  it("skips already-stored events, making re-import idempotent", async () => {
    const batch = [at(0, "a"), at(5, "b")];
    await repo.save(batch);
    const reimport = await repo.save(batch);
    expect(reimport).toEqual({ imported: 0, skipped: 2 });
    await expect(repo.count()).resolves.toBe(2);
  });

  it("skips in-batch duplicates beyond the first occurrence", async () => {
    const first = at(0, "a");
    await expect(repo.save([first, { ...first }])).resolves.toEqual({
      imported: 1,
      skipped: 1,
    });
    await expect(repo.count()).resolves.toBe(1);
  });

  it("rejects an invalid batch and writes nothing", async () => {
    await repo.save([at(0, "a")]);
    await expect(
      repo.save([at(5, "b"), { ...at(10, "c"), activeMs: -1 }]),
    ).rejects.toBeInstanceOf(EventValidationError);
    // The valid event in the failed batch must not have leaked in.
    await expect(repo.count()).resolves.toBe(1);
  });

  it("lists events in [from, to), chronological with id tie-breaks", async () => {
    await repo.save([
      at(30, "late"),
      at(0, "early-b"),
      at(0, "early-a"),
      at(60, "outside-after"),
    ]);
    const listed = await repo.list(hourWindow(0, 30));
    expect(listed.map((event) => event.id)).toEqual([
      learningEventId("ChatGPT", "early-a"),
      learningEventId("ChatGPT", "early-b"),
    ]);
  });

  it("delete reports whether the event existed", async () => {
    await repo.save([at(0, "a")]);
    await expect(repo.delete(learningEventId("ChatGPT", "a"))).resolves.toBe(
      true,
    );
    await expect(repo.delete(learningEventId("ChatGPT", "a"))).resolves.toBe(
      false,
    );
    await expect(repo.count()).resolves.toBe(0);
  });

  it("clear drops everything and the store keeps working", async () => {
    await repo.save([at(0, "a"), at(5, "b")]);
    await repo.clear();
    await expect(repo.count()).resolves.toBe(0);
    await expect(repo.save([at(5, "b")])).resolves.toEqual({
      imported: 1,
      skipped: 0,
    });
  });
}

describe("EventRepository — in-memory", () => {
  defineRepositoryBehavior(() => new InMemoryEventRepository());
});

describe("EventRepository — IndexedDB", () => {
  let databaseCounter = 0;
  defineRepositoryBehavior(
    () =>
      new IndexedDbEventRepository({
        // Unique database per instance: no state leaks between tests.
        databaseName: `brainbag-test-${(databaseCounter += 1)}`,
      }),
  );
});
