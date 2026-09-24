// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { describe, expect, it } from "vitest";
import {
  ChatGptExportConnector,
} from "@/lib/connectors/chatgpt-export-connector";
import { LearningEventSchema } from "@/lib/events/learning-event";
import { loadFixture } from "./fixture-loader";

const connector = new ChatGptExportConnector();

// Fixture arithmetic (tests/unit/connectors/fixtures/chatgpt-conversations.json):
// conv-a prompt: "Explain gradient descent simply" = 31 chars.
// conv-a response: "Think of descending a hill in fog." (34) + code "for step in steps" (17) = 51; the system message is ignored.
// conv-b prompt: "Explain Rust ownership" = 22 chars.
// conv-b response: parts joined with "\n": "Ownership rules are move and borrow." (36) + "\n" + "Short version." (14) = 51.
const CONV_A = { promptChars: 31, responseChars: 51 };
const CONV_B = { promptChars: 22, responseChars: 51 };

describe("ChatGptExportConnector.canImport", () => {
  it("claims the native conversations.json shape", () => {
    expect(connector.canImport(loadFixture("chatgpt-conversations.json"))).toBe(
      true,
    );
  });

  it("rejects Claude's shape and unrelated JSON", () => {
    expect(connector.canImport(loadFixture("claude-conversations.json"))).toBe(
      false,
    );
    expect(connector.canImport(loadFixture("unsupported.json"))).toBe(false);
    expect(
      connector.canImport({ name: "conversations.json", text: "{not json" }),
    ).toBe(false);
  });
});

describe("ChatGptExportConnector.parse", () => {
  it("maps the happy path to schema-valid conversation events", () => {
    const { events, skipped } = connector.parse(
      loadFixture("chatgpt-conversations.json"),
    );
    expect(skipped).toBe(0);
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(LearningEventSchema.safeParse(event).success).toBe(true);
    }
  });

  it("carries source provenance, dedupe id, and UTC-normalized epoch timestamps", () => {
    const { events } = connector.parse(
      loadFixture("chatgpt-conversations.json"),
    );
    const [convA, convB] = events;
    expect(convA.id).toBe("ChatGPT:conv-a");
    expect(convA.sourceTool).toBe("ChatGPT");
    expect(convA.activityType).toBe("conversation");
    expect(convA.occurredAt).toBe("2026-09-01T10:00:00.250Z");
    expect(convA.nativeId).toBe("conv-a");
    expect(convA.importedVia).toBe("chatgpt-export");
    expect(convA.activeMs).toBe(0);
    expect(convB.occurredAt).toBe("2026-09-02T10:00:00.000Z");
    expect(convB.id).toBe("ChatGPT:conv-b");
  });

  it("pools message volumes per conversation, skipping system roles", () => {
    const { events } = connector.parse(
      loadFixture("chatgpt-conversations.json"),
    );
    const [convA, convB] = events;
    expect(convA.promptChars).toBe(CONV_A.promptChars);
    expect(convA.responseChars).toBe(CONV_A.responseChars);
    expect(convB.promptChars).toBe(CONV_B.promptChars);
    expect(convB.responseChars).toBe(CONV_B.responseChars);
  });

  it("skips malformed conversations without throwing", () => {
    const result = connector.parse(loadFixture("chatgpt-malformed.json"));
    expect(result.events.map((event) => event.nativeId)).toEqual(["conv-ok"]);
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
    const first = connector.parse(loadFixture("chatgpt-conversations.json"));
    const second = connector.parse(loadFixture("chatgpt-conversations.json"));
    expect(second.events.map((event) => event.id)).toEqual(
      first.events.map((event) => event.id),
    );
  });
});
