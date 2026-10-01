// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import { ClaudeExportConnector } from "@/lib/connectors/claude-export-connector";
import { LearningEventSchema } from "@/lib/events/learning-event";
import { loadFixture } from "./fixture-loader";

const connector = new ClaudeExportConnector();

// Fixture arithmetic (tests/unit/connectors/fixtures/claude-conversations.json):
// conv-a prompt: "Walk me through the borrow checker" = 34 chars.
// conv-a response: "The borrow checker enforces lifetimes at compile time." (54) + content block "One rule per reference." (23) = 77.
// conv-b prompt: "Summarize this document" = 23; response: "Here is the summary." = 20.
const CONV_A = { promptChars: 34, responseChars: 77 };
const CONV_B = { promptChars: 23, responseChars: 20 };

describe("ClaudeExportConnector.canImport", () => {
  it("claims the native conversations.json shape", () => {
    expect(connector.canImport(loadFixture("claude-conversations.json"))).toBe(
      true,
    );
  });

  it("rejects ChatGPT's shape and unrelated JSON", () => {
    expect(connector.canImport(loadFixture("chatgpt-conversations.json"))).toBe(
      false,
    );
    expect(connector.canImport(loadFixture("unsupported.json"))).toBe(false);
    expect(
      connector.canImport({ name: "conversations.json", text: "[1, 2, 3]" }),
    ).toBe(false);
  });
});

describe("ClaudeExportConnector.parse", () => {
  it("maps the happy path to schema-valid conversation events", () => {
    const { events, skipped } = connector.parse(
      loadFixture("claude-conversations.json"),
    );
    expect(skipped).toBe(0);
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(LearningEventSchema.safeParse(event).success).toBe(true);
    }
  });

  it("normalizes ISO timestamps with offsets to UTC", () => {
    const { events } = connector.parse(
      loadFixture("claude-conversations.json"),
    );
    const [convA, convB] = events;
    expect(convA.occurredAt).toBe("2026-09-03T08:30:00.000Z");
    // "2026-09-04T12:00:00+02:00" normalized to UTC.
    expect(convB.occurredAt).toBe("2026-09-04T10:00:00.000Z");
    expect(convA.id).toBe("Claude:claude-uuid-a");
    expect(convA.sourceTool).toBe("Claude");
    expect(convA.importedVia).toBe("claude-export");
    expect(convA.activeMs).toBe(0);
  });

  it("pools human turns into promptChars and assistant turns into responseChars", () => {
    const { events } = connector.parse(
      loadFixture("claude-conversations.json"),
    );
    const [convA, convB] = events;
    expect(convA.promptChars).toBe(CONV_A.promptChars);
    expect(convA.responseChars).toBe(CONV_A.responseChars);
    expect(convB.promptChars).toBe(CONV_B.promptChars);
    expect(convB.responseChars).toBe(CONV_B.responseChars);
  });

  it("reads content blocks only when the flat text field is empty", () => {
    const { events } = connector.parse(
      loadFixture("claude-conversations.json"),
    );
    // conv-a's third message has text: "" plus content blocks; the fixture's
    // responseChars arithmetic above already includes its block text once.
    expect(events[0].responseChars).toBe(CONV_A.responseChars);
  });

  it("skips malformed conversations without throwing", () => {
    const result = connector.parse(loadFixture("claude-malformed.json"));
    expect(result.events.map((event) => event.nativeId)).toEqual([
      "claude-ok",
    ]);
    expect(result.skipped).toBe(4);
  });

  it("throws UnsupportedImportError on a top-level shape mismatch", () => {
    expect(() => connector.parse(loadFixture("unsupported.json"))).toThrowError(
      "not a supported export format",
    );
    expect(() =>
      connector.parse({ name: "conversations.json", text: "{not json" }),
    ).toThrowError("not a supported export format");
  });

  it("is idempotent across re-imports — same ids, same order", () => {
    const first = connector.parse(loadFixture("claude-conversations.json"));
    const second = connector.parse(loadFixture("claude-conversations.json"));
    expect(second.events.map((event) => event.id)).toEqual(
      first.events.map((event) => event.id),
    );
  });
});
