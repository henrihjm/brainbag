// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import {
  ACTIVITY_TYPES,
  LearningEventSchema,
  learningEventId,
} from "@/lib/events/learning-event";
import { generateDemoEvents } from "@/lib/events/demo-generator";

const NOW = "2026-09-24T12:00:00.000Z";
const DEFAULTS = { now: NOW } as const;

const shareOf = (events: string[], tool: string): number =>
  events.filter((sourceTool) => sourceTool === tool).length / events.length;

describe("generateDemoEvents", () => {
  it("is deterministic for a fixed seed and anchor", () => {
    const first = generateDemoEvents(DEFAULTS);
    const second = generateDemoEvents(DEFAULTS);
    expect(second).toEqual(first);
  });

  it("varies with the seed", () => {
    const first = generateDemoEvents({ ...DEFAULTS, seed: 1 });
    const second = generateDemoEvents({ ...DEFAULTS, seed: 2 });
    expect(second).not.toEqual(first);
  });

  it("produces only schema-valid demo events", () => {
    const events = generateDemoEvents(DEFAULTS);
    expect(events.length).toBeGreaterThan(100);
    for (const event of events) {
      expect(() => LearningEventSchema.parse(event)).not.toThrow();
      expect(event.importedVia).toBe("demo");
    }
  });

  it("keeps every timestamp in UTC inside the generated window", () => {
    const events = generateDemoEvents(DEFAULTS);
    const windowStart = "2026-08-26T00:00:00.000Z"; // 30 calendar days back
    for (const event of events) {
      expect(event.occurredAt.endsWith("Z")).toBe(true);
      expect(event.occurredAt >= windowStart).toBe(true);
      expect(event.occurredAt < NOW).toBe(true);
    }
  });

  it("never reuses an id or native id", () => {
    const events = generateDemoEvents(DEFAULTS);
    expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    expect(new Set(events.map((event) => event.nativeId)).size).toBe(
      events.length,
    );
    for (const event of events) {
      expect(event.id).toBe(
        learningEventId(event.sourceTool, event.nativeId),
      );
    }
  });

  it("distributes events across sources close to the spec's shares", () => {
    const events = generateDemoEvents(DEFAULTS);
    const tools = events.map((event) => event.sourceTool);

    const expected: Record<string, number> = {
      ChatGPT: 0.41,
      Claude: 0.33,
      Gemini: 0.12,
      Cursor: 0.09,
      "GitHub Copilot": 0.05,
    };
    // Seeded but still sampled — a ±7pt tolerance keeps the test about the
    // distribution, not about a specific roll of the PRNG.
    for (const [tool, weight] of Object.entries(expected)) {
      expect(shareOf(tools, tool)).toBeGreaterThan(weight - 0.07);
      expect(shareOf(tools, tool)).toBeLessThan(weight + 0.07);
    }
    expect(new Set(tools)).toEqual(new Set(Object.keys(expected)));
  });

  it("concentrates the ranking where the spec puts it: ChatGPT first", () => {
    const events = generateDemoEvents(DEFAULTS);
    const tools = events.map((event) => event.sourceTool);
    expect(shareOf(tools, "ChatGPT")).toBeGreaterThan(shareOf(tools, "Claude"));
  });

  it("splits activity types per source profile", () => {
    const events = generateDemoEvents(DEFAULTS);
    const byTool = new Map<string, Set<string>>();
    for (const event of events) {
      const types = byTool.get(event.sourceTool) ?? new Set<string>();
      types.add(event.activityType);
      byTool.set(event.sourceTool, types);
    }
    // Code assistants only ever produce code sessions.
    expect(byTool.get("Cursor")).toEqual(new Set(["codeSession"]));
    expect(byTool.get("GitHub Copilot")).toEqual(new Set(["codeSession"]));
    // Chat assistants use conversation-heavy mixes; ChatGPT's 5% agentRun
    // share must also surface over ~120 events.
    for (const tool of ["ChatGPT", "Claude", "Gemini"]) {
      expect(
        [...byTool.get(tool)!].every((type) =>
          ACTIVITY_TYPES.includes(type as "conversation"),
        ),
      ).toBe(true);
    }
    expect(byTool.get("ChatGPT")!.size).toBe(3);
    expect(byTool.get("Claude")!.size).toBe(3);
    expect(byTool.get("Gemini")!.size).toBe(2);
  });

  it("always reports plausible magnitudes", () => {
    const events = generateDemoEvents(DEFAULTS);
    for (const event of events) {
      expect(event.activeMs).toBeGreaterThan(0);
      expect(event.promptChars).toBeGreaterThan(0);
      expect(event.responseChars).toBeGreaterThan(0);
    }
  });

  it("honors the days option", () => {
    const events = generateDemoEvents({ ...DEFAULTS, days: 7 });
    const windowStart = "2026-09-18T00:00:00.000Z";
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event.occurredAt >= windowStart).toBe(true);
      expect(event.occurredAt < NOW).toBe(true);
    }
  });

  it("rejects an unparseable anchor", () => {
    expect(() => generateDemoEvents({ now: "not-a-date" })).toThrowError(
      /now/,
    );
  });
});
