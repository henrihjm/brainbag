// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { learningEventId, type ActivityType, type LearningEvent } from "./learning-event";

export interface DemoGeneratorOptions {
  /** Seed for the deterministic generator — same seed and anchor produce identical events. */
  seed?: number;
  /** How many calendar days (UTC) of history to generate. Default 30. */
  days?: number;
  /** ISO UTC "now" anchor; defaults to the real clock. Used by tests. */
  now?: string;
}

interface DemoSourceProfile {
  tool: string;
  /** Share of demo events — mirrors the spec's ranked-bar mock. */
  weight: number;
  /** How the tool's interactions split across activity types. */
  activityMix: ReadonlyArray<readonly [ActivityType, number]>;
}

const DEMO_SOURCES: readonly DemoSourceProfile[] = [
  {
    tool: "ChatGPT",
    weight: 0.41,
    activityMix: [
      ["conversation", 0.7],
      ["prompt", 0.25],
      ["agentRun", 0.05],
    ],
  },
  {
    tool: "Claude",
    weight: 0.33,
    activityMix: [
      ["conversation", 0.65],
      ["prompt", 0.25],
      ["agentRun", 0.1],
    ],
  },
  {
    tool: "Gemini",
    weight: 0.12,
    activityMix: [
      ["conversation", 0.75],
      ["prompt", 0.25],
    ],
  },
  {
    tool: "Cursor",
    weight: 0.09,
    activityMix: [["codeSession", 1]],
  },
  {
    tool: "GitHub Copilot",
    weight: 0.05,
    activityMix: [["codeSession", 1]],
  },
];

/** Plausible active-time ranges in minutes — demo sources can always say. */
const ACTIVE_MINUTES: Record<ActivityType, { min: number; max: number }> = {
  conversation: { min: 3, max: 25 },
  prompt: { min: 1, max: 6 },
  codeSession: { min: 10, max: 90 },
  agentRun: { min: 5, max: 40 },
};

/** Plausible prompt/response volumes in characters. */
const PROMPT_CHARS: Record<ActivityType, { min: number; max: number }> = {
  conversation: { min: 20, max: 600 },
  prompt: { min: 80, max: 2_000 },
  codeSession: { min: 200, max: 5_000 },
  agentRun: { min: 300, max: 3_000 },
};

const RESPONSE_CHARS: Record<ActivityType, { min: number; max: number }> = {
  conversation: { min: 500, max: 8_000 },
  prompt: { min: 200, max: 4_000 },
  codeSession: { min: 100, max: 2_000 },
  agentRun: { min: 1_000, max: 20_000 },
};

const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;

/** Deterministic PRNG (mulberry32) so demo output is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ranged = (rng: () => number, min: number, max: number): number =>
  min + (max - min) * rng();

/** Uniform but clustered low — active times and volumes skew small. */
const skewed = (rng: () => number, min: number, max: number): number =>
  min + (max - min) * rng() * rng();

function pickWeighted<T>(
  rng: () => number,
  items: readonly T[],
  weightOf: (item: T) => number,
): T {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0);
  let roll = rng() * total;
  for (const item of items) {
    roll -= weightOf(item);
    if (roll < 0) return item;
  }
  return items[items.length - 1];
}

const startOfUtcDay = (ms: number): number => {
  const date = new Date(ms);
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
};

const slug = (tool: string): string =>
  tool.toLowerCase().replace(/[^a-z0-9]+/g, "-");

interface DemoEventParts {
  tool: string;
  activityType: ActivityType;
  activeMs: number;
  promptChars: number;
  responseChars: number;
  occurredAtMs: number;
}

const buildEvent = (parts: DemoEventParts, sequence: number): LearningEvent => {
  const nativeId = `${slug(parts.tool)}-${new Date(parts.occurredAtMs)
    .toISOString()
    .slice(0, 10)}-${String(sequence).padStart(4, "0")}`;
  return {
    id: learningEventId(parts.tool, nativeId),
    sourceTool: parts.tool,
    activityType: parts.activityType,
    occurredAt: new Date(parts.occurredAtMs).toISOString(),
    activeMs: Math.round(parts.activeMs),
    promptChars: Math.round(parts.promptChars),
    responseChars: Math.round(parts.responseChars),
    nativeId,
    importedVia: "demo",
  };
};

/**
 * Generate the demo library: a deterministic, realistic distribution of
 * LearningEvents across AI tools and activity types — the dashboard's
 * first-run data and a fixture for tests. Never hits the network.
 */
export function generateDemoEvents(
  options: DemoGeneratorOptions = {},
): LearningEvent[] {
  const seed = options.seed ?? 20260924;
  const days = options.days ?? 30;
  const nowMs =
    options.now !== undefined ? Date.parse(options.now) : Date.now();
  if (!Number.isFinite(nowMs)) {
    throw new Error(`Invalid demo anchor "now": ${options.now}`);
  }

  const rng = mulberry32(seed);
  const events: LearningEvent[] = [];

  for (let dayOffset = days - 1; dayOffset >= 0; dayOffset -= 1) {
    const dayStartMs = startOfUtcDay(nowMs - dayOffset * MS_PER_DAY);
    const isWeekend = [0, 6].includes(new Date(dayStartMs).getUTCDay());
    const dailyCount = Math.round(
      ranged(rng, isWeekend ? 2 : 5, isWeekend ? 5 : 14),
    );

    for (let index = 0; index < dailyCount; index += 1) {
      // Interactions cluster in working hours (08:00–22:00 UTC).
      const occurredAtMs =
        dayStartMs +
        Math.floor(ranged(rng, 8, 22)) * MS_PER_HOUR +
        Math.floor(ranged(rng, 0, 60)) * MS_PER_MINUTE +
        Math.floor(rng() * MS_PER_MINUTE);
      // Today's not-yet-happened hours produce nothing.
      if (occurredAtMs >= nowMs) continue;

      const profile = pickWeighted(rng, DEMO_SOURCES, (source) => source.weight);
      const [activityType] = pickWeighted(
        rng,
        profile.activityMix,
        ([, weight]) => weight,
      );
      const minutes = skewed(
        rng,
        ACTIVE_MINUTES[activityType].min,
        ACTIVE_MINUTES[activityType].max,
      );

      events.push(
        buildEvent(
          {
            tool: profile.tool,
            activityType,
            activeMs: minutes * MS_PER_MINUTE,
            promptChars: skewed(
              rng,
              PROMPT_CHARS[activityType].min,
              PROMPT_CHARS[activityType].max,
            ),
            responseChars: skewed(
              rng,
              RESPONSE_CHARS[activityType].min,
              RESPONSE_CHARS[activityType].max,
            ),
            occurredAtMs,
          },
          events.length,
        ),
      );
    }
  }

  return events;
}
