import { describe, expect, it } from "vitest";
import { bucketTimeline, noteTimestamp, startOfWeek } from "./timeline";
import type { TimelineNote } from "./types";

function note(path: string, ts: number, created: number | null = ts): TimelineNote {
  return { path, title: path, created, mtime: ts };
}

/** Thursday 2026-09-24 12:00 UTC. */
const NOW = new Date("2026-09-24T12:00:00Z");

describe("bucketTimeline", () => {
  it("puts today's notes in a Today bucket", () => {
    const buckets = bucketTimeline([note("a.md", NOW.getTime())], NOW);
    expect(buckets).toHaveLength(1);
    expect(buckets[0]).toMatchObject({ label: "Today", kind: "day" });
  });

  it("labels yesterday", () => {
    const yesterday = NOW.getTime() - 86_400_000;
    const buckets = bucketTimeline([note("a.md", yesterday)], NOW);
    expect(buckets[0].label).toBe("Yesterday");
  });

  it("labels days 2-6 with their weekday name", () => {
    const threeDaysAgo = NOW.getTime() - 3 * 86_400_000;
    const buckets = bucketTimeline([note("a.md", threeDaysAgo)], NOW);
    expect(buckets[0].kind).toBe("day");
    expect(buckets[0].label).toMatch(
      /Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday/,
    );
  });

  it("buckets notes older than a week into 'Week of <date>' groups", () => {
    const tenDaysAgo = NOW.getTime() - 10 * 86_400_000;
    const buckets = bucketTimeline([note("a.md", tenDaysAgo)], NOW);
    expect(buckets[0].kind).toBe("week");
    expect(buckets[0].label).toMatch(/^Week of/);
  });

  it("groups two notes from the same past week into one bucket", () => {
    const elevenDaysAgo = NOW.getTime() - 11 * 86_400_000; // Sunday
    const twelveDaysAgo = NOW.getTime() - 12 * 86_400_000; // Saturday
    const buckets = bucketTimeline(
      [note("a.md", elevenDaysAgo), note("b.md", twelveDaysAgo)],
      NOW,
    );
    expect(buckets).toHaveLength(1);
    expect(buckets[0].notes.map((n) => n.path)).toEqual(["a.md", "b.md"]);
  });

  it("prefers created over mtime and falls back to mtime when created is null", () => {
    const created = NOW.getTime() - 86_400_000;
    const mtime = NOW.getTime();
    const buckets = bucketTimeline([{ path: "a.md", title: "a", created, mtime }], NOW);
    expect(buckets[0].label).toBe("Yesterday");

    const fallback = bucketTimeline([{ path: "a.md", title: "a", created: null, mtime }], NOW);
    expect(fallback[0].label).toBe("Today");
  });

  it("parks undated notes in Earlier", () => {
    const buckets = bucketTimeline([note("a.md", 0, 0)], NOW);
    expect(buckets[0].label).toBe("Earlier");
  });

  it("sorts notes within a bucket newest first", () => {
    const morning = NOW.getTime() - 3_600_000;
    const noon = NOW.getTime();
    const buckets = bucketTimeline([note("early.md", morning), note("late.md", noon)], NOW);
    expect(buckets[0].notes.map((n) => n.path)).toEqual(["late.md", "early.md"]);
  });
});

describe("startOfWeek", () => {
  it("returns the Monday 00:00 of the week", () => {
    // 2026-09-24 is a Thursday; that week's Monday is 2026-09-21.
    const monday = startOfWeek(new Date("2026-09-24T15:30:00Z"));
    expect(monday.getDate()).toBe(21);
    expect(monday.getMonth()).toBe(8); // September
    expect(monday.getHours()).toBe(0);
  });

  it("maps a Monday to itself at midnight", () => {
    const monday = startOfWeek(new Date("2026-09-21T09:00:00Z"));
    expect(monday.getDate()).toBe(21);
  });
});

describe("noteTimestamp", () => {
  it("falls back to mtime", () => {
    expect(noteTimestamp({ path: "a", title: "a", created: null, mtime: 5 })).toBe(5);
    expect(noteTimestamp({ path: "a", title: "a", created: 9, mtime: 5 })).toBe(9);
  });
});
