// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { learningEventId, type LearningEvent } from "./learning-event";

/** Sequential suffix so distinct fixtures never collide on the dedupe key. */
let fixtureSequence = 0;

/**
 * Build one valid {@link LearningEvent} for tests — every field filled with a
 * plausible value, overridable field by field. Test infrastructure, not part
 * of the app surface.
 */
export function makeLearningEvent(
  overrides: Partial<LearningEvent> = {},
): LearningEvent {
  fixtureSequence += 1;
  const sequence = fixtureSequence;
  return {
    id: learningEventId("ChatGPT", `native-${sequence}`),
    sourceTool: "ChatGPT",
    activityType: "conversation",
    occurredAt: "2026-09-24T10:00:00.000Z",
    activeMs: 5 * 60_000,
    promptChars: 240,
    responseChars: 1_800,
    nativeId: `native-${sequence}`,
    importedVia: "demo",
    ...overrides,
  };
}
