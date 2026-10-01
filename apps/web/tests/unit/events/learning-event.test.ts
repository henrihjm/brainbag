// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { expect } from "vitest";
import { describe, it } from "vitest";
import {
  ACTIVITY_TYPES,
  LearningEventSchema,
  learningEventId,
} from "@/lib/events/learning-event";
import { makeLearningEvent } from "@/lib/events/testing";

describe("LearningEventSchema", () => {
  it("accepts a fully valid event", () => {
    const event = makeLearningEvent();
    expect(LearningEventSchema.parse(event)).toEqual(event);
  });

  it("accepts zero active time when a source cannot say", () => {
    expect(() =>
      LearningEventSchema.parse(makeLearningEvent({ activeMs: 0 })),
    ).not.toThrow();
  });

  it("rejects malformed fields with the failing path named", () => {
    // Deliberately malformed at runtime, so typed as raw records — the
    // compile-time types already forbid constructing these from app code.
    const cases: Array<{ field: string; invalid: Record<string, unknown> }> = [
      { field: "id", invalid: { id: "" } },
      { field: "sourceTool", invalid: { sourceTool: "" } },
      { field: "activityType", invalid: { activityType: "meditation" } },
      // A non-UTC timestamp must not sneak past the UTC normal form.
      { field: "occurredAt", invalid: { occurredAt: "2026-09-24T12:00:00+02:00" } },
      { field: "occurredAt", invalid: { occurredAt: "not-a-timestamp" } },
      { field: "activeMs", invalid: { activeMs: -1 } },
      { field: "activeMs", invalid: { activeMs: 1.5 } },
      { field: "promptChars", invalid: { promptChars: -10 } },
      { field: "responseChars", invalid: { responseChars: 2.5 } },
      { field: "nativeId", invalid: { nativeId: "" } },
      { field: "importedVia", invalid: { importedVia: "" } },
    ];

    for (const { field, invalid } of cases) {
      const candidate = { ...makeLearningEvent(), ...invalid };
      const result = LearningEventSchema.safeParse(candidate);
      expect(result.success, `expected ${field} to be rejected`).toBe(false);
      if (!result.success) {
        const paths = result.error.issues.map((issue) => issue.path[0]);
        expect(paths, `expected rejection to name ${field}`).toContain(field);
      }
    }
  });

  it("strips unknown extra fields from the stored normal form", () => {
    // zod objects strip unknown keys by default; the stored normal form
    // therefore never carries importer-specific baggage.
    const parsed = LearningEventSchema.parse({
      ...makeLearningEvent(),
      importerNote: "scratch",
    });
    expect(parsed).not.toHaveProperty("importerNote");
  });
});

describe("ACTIVITY_TYPES", () => {
  it("is the open-set basis the schema validates against", () => {
    expect(ACTIVITY_TYPES).toEqual([
      "conversation",
      "prompt",
      "codeSession",
      "agentRun",
    ]);
  });
});

describe("learningEventId", () => {
  it("composes the dedupe key from tool and native id", () => {
    expect(learningEventId("ChatGPT", "conversation-42")).toBe(
      "ChatGPT:conversation-42",
    );
  });
});
