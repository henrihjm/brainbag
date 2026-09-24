import { describe, expect, it } from "vitest";

import {
  aggregateActivityBySource,
  aggregateBySource,
  aggregateByWeek,
  metricValue,
  utcWeekStart,
} from "@/lib/dashboard/aggregations";
import { ACTIVITY_TYPES } from "@/lib/events/learning-event";
import { makeLearningEvent } from "@/lib/events/testing";

describe("metricValue", () => {
  it("counts every event as 1 under the events metric", () => {
    const event = makeLearningEvent({ activeMs: 0 });
    expect(metricValue(event, "events")).toBe(1);
  });

  it("returns the event's activeMs under the active-time metric", () => {
    const event = makeLearningEvent({ activeMs: 90_000 });
    expect(metricValue(event, "activeTime")).toBe(90_000);
  });
});

describe("aggregateBySource", () => {
  it("ranks sources by event count with shares summing to 1", () => {
    const events = [
      makeLearningEvent({ sourceTool: "Claude" }),
      makeLearningEvent({ sourceTool: "Claude" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "ChatGPT" }),
      makeLearningEvent({ sourceTool: "Gemini" }),
    ];

    const shares = aggregateBySource(events, "events");

    expect(shares.map(({ source, total, rank }) => [source, total, rank])).toEqual([
      ["ChatGPT", 3, 1],
      ["Claude", 2, 2],
      ["Gemini", 1, 3],
    ]);
    expect(shares.reduce((sum, item) => sum + item.share, 0)).toBeCloseTo(1);
    expect(shares[0].share).toBeCloseTo(0.5);
  });

  it("breaks ties alphabetically, stably regardless of input order", () => {
    const anthropic = makeLearningEvent({ sourceTool: "Anthropic" });
    const zed = makeLearningEvent({ sourceTool: "Zed" });

    const forward = aggregateBySource([anthropic, zed], "events");
    const backward = aggregateBySource([zed, anthropic], "events");

    expect(forward.map((item) => item.source)).toEqual(["Anthropic", "Zed"]);
    expect(backward.map((item) => item.source)).toEqual(["Anthropic", "Zed"]);
    expect(forward.map((item) => item.rank)).toEqual([1, 2]);
  });

  it("ranks by active time when that metric is chosen", () => {
    const events = [
      makeLearningEvent({ sourceTool: "ChatGPT", activeMs: 30 * 60_000 }),
      makeLearningEvent({ sourceTool: "Cursor", activeMs: 90 * 60_000 }),
    ];

    const shares = aggregateBySource(events, "activeTime");

    expect(shares.map((item) => item.source)).toEqual(["Cursor", "ChatGPT"]);
    expect(shares[0].total).toBe(90 * 60_000);
    expect(shares[0].share).toBeCloseTo(0.75);
  });

  it("returns an empty list for an empty window, never NaN", () => {
    expect(aggregateBySource([], "events")).toEqual([]);
    expect(aggregateBySource([], "activeTime")).toEqual([]);
  });

  it("returns zero shares, not NaN, when every active time is 0", () => {
    const events = [
      makeLearningEvent({ sourceTool: "ChatGPT", activeMs: 0 }),
      makeLearningEvent({ sourceTool: "Claude", activeMs: 0 }),
    ];

    const shares = aggregateBySource(events, "activeTime");

    expect(shares).toHaveLength(2);
    for (const item of shares) {
      expect(item.share).toBe(0);
      expect(Number.isNaN(item.share)).toBe(false);
    }
  });
});

describe("utcWeekStart", () => {
  it("maps a Thursday to its Monday", () => {
    expect(utcWeekStart("2026-09-24T15:30:00.000Z")).toBe("2026-09-21");
  });

  it("maps a Sunday back one week to Monday", () => {
    expect(utcWeekStart("2026-09-20T23:59:00.000Z")).toBe("2026-09-14");
  });

  it("keeps Monday itself", () => {
    expect(utcWeekStart("2026-09-21T00:00:00.000Z")).toBe("2026-09-21");
  });
});

describe("aggregateByWeek", () => {
  it("zero-fills empty weeks between the first and last event", () => {
    const events = [
      makeLearningEvent({
        occurredAt: "2026-09-28T10:00:00.000Z",
        sourceTool: "ChatGPT",
      }),
      makeLearningEvent({
        occurredAt: "2026-09-14T10:00:00.000Z",
        sourceTool: "Claude",
      }),
    ];

    const weeks = aggregateByWeek(events, "events");

    expect(weeks.map((week) => week.weekStart)).toEqual([
      "2026-09-14",
      "2026-09-21",
      "2026-09-28",
    ]);
    expect(weeks[1].total).toBe(0);
    expect(weeks[1].bySource).toEqual({ ChatGPT: 0, Claude: 0 });
    expect(weeks[0].bySource).toEqual({ ChatGPT: 0, Claude: 1 });
    expect(weeks[2].bySource).toEqual({ ChatGPT: 1, Claude: 0 });
  });

  it("stacks every source present anywhere, zero where silent", () => {
    const events = [
      makeLearningEvent({
        occurredAt: "2026-09-22T09:00:00.000Z",
        sourceTool: "ChatGPT",
      }),
      makeLearningEvent({
        occurredAt: "2026-09-22T10:00:00.000Z",
        sourceTool: "Gemini",
      }),
      makeLearningEvent({
        occurredAt: "2026-09-22T11:00:00.000Z",
        sourceTool: "Cursor",
      }),
    ];

    const weeks = aggregateByWeek(events, "events");

    expect(weeks).toHaveLength(1);
    expect(weeks[0].bySource).toEqual({
      ChatGPT: 1,
      Cursor: 1,
      Gemini: 1,
    });
    expect(weeks[0].total).toBe(3);
  });

  it("switches to active time within a bucket", () => {
    const events = [
      makeLearningEvent({
        occurredAt: "2026-09-22T09:00:00.000Z",
        sourceTool: "ChatGPT",
        activeMs: 60 * 60_000,
      }),
      makeLearningEvent({
        occurredAt: "2026-09-23T09:00:00.000Z",
        sourceTool: "Claude",
        activeMs: 30 * 60_000,
      }),
      makeLearningEvent({
        occurredAt: "2026-09-23T10:00:00.000Z",
        sourceTool: "Claude",
        activeMs: 30 * 60_000,
      }),
    ];

    const weeks = aggregateByWeek(events, "activeTime");

    expect(weeks[0].bySource).toEqual({
      ChatGPT: 3_600_000,
      Claude: 3_600_000,
    });
    expect(weeks[0].total).toBe(7_200_000);
  });

  it("returns an empty series for an empty window", () => {
    expect(aggregateByWeek([], "events")).toEqual([]);
  });
});

describe("aggregateActivityBySource", () => {
  const events = [
    makeLearningEvent({ sourceTool: "ChatGPT", activityType: "conversation" }),
    makeLearningEvent({ sourceTool: "ChatGPT", activityType: "prompt" }),
    makeLearningEvent({ sourceTool: "Cursor", activityType: "codeSession" }),
  ];

  it("zero-fills every activity type in schema order", () => {
    const mixes = aggregateActivityBySource(events, "events");

    const chatgpt = mixes.find((mix) => mix.source === "ChatGPT");
    expect(chatgpt?.slices.map((slice) => slice.activityType)).toEqual(
      ACTIVITY_TYPES,
    );
    expect(chatgpt?.slices.map((slice) => slice.total)).toEqual([1, 1, 0, 0]);
    expect(chatgpt?.slices.map((slice) => slice.share)).toEqual([
      0.5, 0.5, 0, 0,
    ]);

    const cursor = mixes.find((mix) => mix.source === "Cursor");
    expect(cursor?.slices.map((slice) => slice.total)).toEqual([0, 0, 1, 0]);
  });

  it("orders sources exactly like the ranked view", () => {
    const mixes = aggregateActivityBySource(events, "events");
    const ranked = aggregateBySource(events, "events");
    expect(mixes.map((mix) => mix.source)).toEqual(
      ranked.map((share) => share.source),
    );
  });

  it("keeps each source's slices summing to the source total", () => {
    const mixes = aggregateActivityBySource(events, "events");
    const ranked = aggregateBySource(events, "events");
    for (const mix of mixes) {
      const total = ranked.find((share) => share.source === mix.source)?.total;
      expect(
        mix.slices.reduce((sum, slice) => sum + slice.total, 0),
      ).toBe(total);
    }
  });

  it("returns an empty breakdown for an empty window", () => {
    expect(aggregateActivityBySource([], "events")).toEqual([]);
  });
});
