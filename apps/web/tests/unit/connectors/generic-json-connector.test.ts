// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import { GenericJsonConnector } from "@/lib/connectors/generic-json-connector";
import { LearningEventSchema } from "@/lib/events/learning-event";
import { loadFixture } from "./fixture-loader";

const connector = new GenericJsonConnector();

// Fixture arithmetic (tests/unit/connectors/fixtures/generic-events.json):
// row 1 text "Ask about pruning schedules" = 27 chars.
// row 2 prompt "refactor worker pool" = 20, response "done" = 4 chars.
// row 3 prompt "list exports" = 12, response "ok" = 2 chars.
const ROW_1_PROMPT = 27;
const ROW_2 = { promptChars: 20, responseChars: 4 };
const ROW_3 = { promptChars: 12, responseChars: 2 };

describe("GenericJsonConnector.canImport", () => {
  it("claims the documented events wrapper and bare array shapes", () => {
    expect(connector.canImport(loadFixture("generic-events.json"))).toBe(true);
    expect(
      connector.canImport({ name: "interactions.json", text: '[{"occurredAt":"2026-01-01T00:00:00Z"}]' }),
    ).toBe(true);
  });

  it("rejects shapes neither connector claimed and invalid JSON", () => {
    expect(connector.canImport(loadFixture("unsupported.json"))).toBe(false);
    expect(
      connector.canImport({ name: "blob.json", text: "{not json" }),
    ).toBe(false);
  });
});

describe("GenericJsonConnector.parse", () => {
  it("maps the documented schema to schema-valid events", () => {
    const { events, skipped } = connector.parse(
      loadFixture("generic-events.json"),
    );
    expect(skipped).toBe(0);
    expect(events).toHaveLength(3);
    for (const event of events) {
      expect(LearningEventSchema.safeParse(event).success).toBe(true);
    }
  });

  it("inherits wrapper-level sourceTool and honors row overrides", () => {
    const { events } = connector.parse(loadFixture("generic-events.json"));
    expect(events[0].sourceTool).toBe("Gemini");
    expect(events[1].sourceTool).toBe("Cursor");
    expect(events[0].id).toBe("Gemini:gem-001");
  });

  it("maps volume and activity fields per the documented schema", () => {
    const { events } = connector.parse(loadFixture("generic-events.json"));
    // Row 1: text-only capture counts as prompt volume.
    expect(events[0].promptChars).toBe(ROW_1_PROMPT);
    expect(events[0].responseChars).toBe(0);
    expect(events[0].occurredAt).toBe("2026-09-06T14:00:00.000Z");
    // Row 2: prompt/response split, epoch-seconds timestamp, activeMs carried.
    expect(events[1].activityType).toBe("codeSession");
    expect(events[1].promptChars).toBe(ROW_2.promptChars);
    expect(events[1].responseChars).toBe(ROW_2.responseChars);
    expect(events[1].occurredAt).toBe("2026-09-02T10:00:00.000Z");
    expect(events[1].activeMs).toBe(300000);
    // Row 3: activityType defaults to conversation.
    expect(events[2].activityType).toBe("conversation");
    expect(events[2].promptChars).toBe(ROW_3.promptChars);
    expect(events[2].responseChars).toBe(ROW_3.responseChars);
  });

  it("derives a stable hashed nativeId when the row has none", () => {
    const first = connector.parse(loadFixture("generic-events.json"));
    const second = connector.parse(loadFixture("generic-events.json"));
    for (let index = 0; index < first.events.length; index += 1) {
      expect(first.events[index].nativeId).toBe(second.events[index].nativeId);
    }
    const hashed = first.events[1].nativeId;
    expect(hashed).toMatch(/^[0-9a-f]{8}$/);
    expect(first.events[1].id).toBe(`Cursor:${hashed}`);
  });

  it("accepts the documented timestamp aliases", () => {
    const { events, skipped } = connector.parse({
      name: "interactions.json",
      text: JSON.stringify([
        { sourceTool: "Gemini", timestamp: "2026-01-15T10:30:00Z", text: "aliased" },
        { sourceTool: "Gemini", createdAt: "2026-01-16T10:30:00Z" },
      ]),
    });
    expect(skipped).toBe(0);
    expect(events.map((event) => event.occurredAt)).toEqual([
      "2026-01-15T10:30:00.000Z",
      "2026-01-16T10:30:00.000Z",
    ]);
  });

  it("skips rows failing required fields without throwing", () => {
    const result = connector.parse(loadFixture("generic-malformed.json"));
    expect(result.events).toHaveLength(1);
    expect(result.events[0].sourceTool).toBe("Gemini");
    expect(result.skipped).toBe(4);
  });

  it("throws UnsupportedImportError on a top-level shape mismatch", () => {
    expect(() => connector.parse(loadFixture("unsupported.json"))).toThrowError(
      "not a supported export format",
    );
    expect(() =>
      connector.parse({ name: "events.json", text: "nope" }),
    ).toThrowError("not a supported export format");
  });
});
