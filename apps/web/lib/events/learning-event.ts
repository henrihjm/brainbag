// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { z } from "zod";

/**
 * How a learning interaction happened. Open set: when brainbag learns to
 * recognize a new interaction shape, add an entry here and every layer
 * (schema, aggregations, UI labels) follows from this one definition.
 */
export const ACTIVITY_TYPES = [
  "conversation",
  "prompt",
  "codeSession",
  "agentRun",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/**
 * One interaction with an AI product — the atom the learning dashboard counts.
 *
 * `sourceTool` is an open set registered by connectors, never a hardcoded enum:
 * the tools where a person interacts with AI (ChatGPT, Claude, Gemini, code
 * assistants, agent runners) are whatever the connectors can observe.
 *
 * Timestamps are normalized to UTC ISO 8601 by whoever constructs the event
 * (importers, the demo generator, later live connectors) — the schema demands
 * the UTC normal form so stored values sort lexicographically.
 */
export const LearningEventSchema = z.object({
  /** Stable and dedupable — build with {@link learningEventId}. */
  id: z.string().min(1, "id must not be empty"),
  /** Which AI tool the interaction came from — the "where" this dashboard answers. */
  sourceTool: z.string().min(1, "sourceTool must not be empty"),
  activityType: z.enum(ACTIVITY_TYPES),
  /** ISO 8601 in UTC (must end in Z). */
  occurredAt: z.iso.datetime(),
  /** Active-time estimate in milliseconds; 0 when the source cannot say. */
  activeMs: z.number().int().nonnegative(),
  /** Prompt volume the user sent, in characters. */
  promptChars: z.number().int().nonnegative(),
  /** Response volume the model returned, in characters. */
  responseChars: z.number().int().nonnegative(),
  /** The source tool's own identifier for this interaction. */
  nativeId: z.string().min(1, "nativeId must not be empty"),
  /** Provenance: "demo" or the id of the connector that produced the event. */
  importedVia: z.string().min(1, "importedVia must not be empty"),
});

export type LearningEvent = z.infer<typeof LearningEventSchema>;

/**
 * Dedupe key across imports: the same tool seeing the same native interaction
 * again is the same event, no matter which file or connector carried it.
 */
export function learningEventId(sourceTool: string, nativeId: string): string {
  return `${sourceTool}:${nativeId}`;
}
