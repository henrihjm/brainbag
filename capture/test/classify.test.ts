/**
 * Declared-interval fixture suite for the classifier (spec acceptance:
 * "Classifier files correctly and hands ambiguity to the inbox").
 *
 * Every fixture asserts three things at once:
 *   1. type        — the winning taxonomy entry,
 *   2. routing     — what capture() does with it (file vs. enqueue to inbox),
 *   3. confidence  — a declared interval: strong [0.8, 1], weak [0.65, 0.8),
 *      low [0, 0.62). The 0.62–0.65 stretch is deliberately uncovered: the
 *      scorer's lattice (see classify.ts) never emits a value there.
 *
 * The weak band is the point of the gate: those captures still file, and the
 * confidenceBand() helper is the weak flag the CLI output surfaces. Blank
 * input is a contract violation, not a filing.
 */

import { describe, expect, it, vi } from "vitest";
import type { Config } from "../src/config.js";
import {
  CUE_TIER_SCORE,
  STRONG_CONFIDENCE,
  type CueTier,
  classify,
  confidenceBand,
  cueConfidence,
} from "../src/classify.js";
import {
  CaptureError,
  type CaptureInput,
  type CapturePorts,
  type FilingDecision,
  type WroteNote,
  capture,
} from "../src/core.js";

// Expanded spec defaults — the same values loadConfig() produces for HOME.
const CFG: Config = {
  store: { path: "/home/testuser/basic-memory", inbox: "inbox" },
  filing: { confidenceThreshold: 0.62, dedupe: true, dedupeSimilarity: 0.85 },
  clipboard: { command: "pbpaste" },
  poller: {
    imapHost: "imap.gmail.com",
    imapPort: 993,
    mailbox: "[Gmail]/brainbag",
    subjectTag: "#brainbag",
    pollIntervalSeconds: 60,
    stateFile: "/home/testuser/.local/state/brainbag/poll-uids.json",
  },
};

const THRESHOLD = CFG.filing.confidenceThreshold;

/** Declared confidence intervals per band (spec: strong ≥ 0.8, weak 0.65–0.79, low < 0.62). */
const BAND_INTERVALS = {
  strong: { min: 0.8, max: 1, maxExclusive: false },
  weak: { min: 0.65, max: 0.8, maxExclusive: true },
  low: { min: 0, max: 0.62, maxExclusive: true },
} as const satisfies Record<"strong" | "weak" | "low", { min: number; max: number; maxExclusive: boolean }>;

type Band = keyof typeof BAND_INTERVALS;

interface Fixture {
  readonly name: string;
  readonly text: string;
  readonly type: FilingDecision["type"];
  readonly band: Band;
  /** "file" → capture() writes a note; "inbox" → capture() enqueues for triage. */
  readonly routing: "file" | "inbox";
  /** Evidence substrings the fixture's decision must contain, when pinned. */
  readonly evidenceIncludes?: readonly string[];
}

const FIXTURES: readonly Fixture[] = [
  // — Strong evidence (≥ 0.8): files directly —
  {
    name: "person: the spec's flagship example (met + pronoun)",
    text: "Met Anna about the pricing rewrite — she wants weekly syncs",
    type: "person",
    band: "strong",
    routing: "file",
    evidenceIncludes: ["cue: met", "pronoun: she"],
  },
  {
    name: "person: explicit conversation verb",
    text: "Talked to Marcus about onboarding the new designers",
    type: "person",
    band: "strong",
    routing: "file",
  },
  {
    name: "person: meal with someone outranks the project vocabulary in the same text",
    text: "Dinner with Priya about the migration timeline",
    type: "person",
    band: "strong",
    routing: "file",
  },
  {
    name: "project: ticket key corroborated by migration and delivery cues",
    text: "Ship the ABC-123 auth migration by Friday",
    type: "project",
    band: "strong",
    routing: "file",
    evidenceIncludes: ["ticket: ABC-123"],
  },
  {
    name: "journal: journal frame plus an explicit date",
    text: "Journal 2026-09-24: finally shipped the parser",
    type: "journal",
    band: "strong",
    routing: "file",
  },
  {
    name: "idea: two weak cues corroborate to exactly the 0.8 strong boundary",
    text: "What if the search ranked by recency?",
    type: "idea",
    band: "strong",
    routing: "file",
  },
  // — Weak evidence (0.65–0.79): files, weak flag surfaced —
  {
    name: "person: single relationship-noun cue",
    text: "My sister is visiting in October",
    type: "person",
    band: "weak",
    routing: "file",
    evidenceIncludes: ["relationship: sister"],
  },
  {
    name: "project: single refactor cue",
    text: "We should finish the onboarding refactor soon",
    type: "project",
    band: "weak",
    routing: "file",
  },
  {
    name: "journal: single day-anchor cue",
    text: "Feeling good after today's run",
    type: "journal",
    band: "weak",
    routing: "file",
    evidenceIncludes: ["cue: today"],
  },
  {
    name: "idea: single musing-form cue",
    text: "How about a reading queue for long-form PDFs",
    type: "idea",
    band: "weak",
    routing: "file",
  },
  // — Low evidence (< 0.62): routes to the inbox —
  {
    name: "idea: single hint cue stays below the threshold",
    text: "Maybe Anna can help with the visa paperwork",
    type: "idea",
    band: "low",
    routing: "inbox",
  },
  {
    name: "project: single delivery hint stays below the threshold",
    text: "We should demo the new dashboard soon",
    type: "project",
    band: "low",
    routing: "inbox",
  },
  {
    name: "journal: single mood hint stays below the threshold",
    text: "Pretty tired after the trip",
    type: "journal",
    band: "low",
    routing: "inbox",
  },
  {
    name: "idea: curiosity phrasing without commitment stays below the threshold",
    text: "Maybe rust iterators deserve a closer look",
    type: "idea",
    band: "low",
    routing: "inbox",
  },
  {
    name: "person: no cue at any tier — all-zero tie resolves to the first type, inboxes at 0",
    text: "Elastic neckbands are underrated",
    type: "person",
    band: "low",
    routing: "inbox",
  },
];

function input(text: string): CaptureInput {
  return { text, source: "argv" };
}

function wrote(path: string, permalink: string): WroteNote {
  return { path, permalink };
}

/** Recorder ports with the real classifier (spied); writes are stubs recording calls. */
function makePorts(): CapturePorts {
  return {
    classify: vi.fn((input_: CaptureInput, cfg: Config) => classify(input_, cfg)),
    enqueueInbox: vi.fn(async (input_: CaptureInput) => wrote("inbox/capture.md", `capture-${input_.text.length}`)),
    findExistingNote: vi.fn(async () => null),
    appendToNote: vi.fn(async () => wrote("person/appended.md", "appended")),
    writeTemplatedNote: vi.fn(async () => wrote("person/templated.md", "templated")),
  };
}

describe("declared-interval fixtures", () => {
  it.each(FIXTURES)("$name", async (fixture) => {
    const decision = classify(input(fixture.text), CFG);

    // 1. Type.
    expect(decision.type, `type for: ${fixture.text}`).toBe(fixture.type);

    // 2. Confidence inside its declared interval.
    const interval = BAND_INTERVALS[fixture.band];
    expect(decision.confidence, `interval min for: ${fixture.text}`).toBeGreaterThanOrEqual(interval.min);
    if (interval.maxExclusive) {
      expect(decision.confidence, `interval max (exclusive) for: ${fixture.text}`).toBeLessThan(interval.max);
    } else {
      expect(decision.confidence, `interval max for: ${fixture.text}`).toBeLessThanOrEqual(interval.max);
    }

    // 3. Band and routing agree with the declared confidence.
    expect(confidenceBand(decision.confidence, THRESHOLD)).toBe(fixture.band);
    expect(decision.confidence >= THRESHOLD).toBe(fixture.routing === "file");

    // 4. Pinned evidence shows up, and every evidence string is non-blank.
    for (const needle of fixture.evidenceIncludes ?? []) {
      expect(decision.evidence, `evidence for: ${fixture.text}`).toContainEqual(needle);
    }
    for (const line of decision.evidence) {
      expect(line.trim().length).toBeGreaterThan(0);
    }

    // 5. Routing through capture() hits the port the band predicts.
    const ports = makePorts();
    const result = await capture(input(fixture.text), CFG, ports);
    if (fixture.routing === "file") {
      expect(ports.writeTemplatedNote).toHaveBeenCalledTimes(1);
      expect(ports.enqueueInbox).not.toHaveBeenCalled();
      expect(result.action).toBe("created");
    } else {
      expect(ports.enqueueInbox).toHaveBeenCalledTimes(1);
      expect(ports.findExistingNote).not.toHaveBeenCalled();
      expect(ports.writeTemplatedNote).not.toHaveBeenCalled();
      expect(result.action).toBe("inboxed");
    }
  });

  it("declares intervals that leave the 0.62–0.65 gap to no fixture", () => {
    // Guard against editing the band table into overlapping or gapped
    // declarations that no longer match the spec's bands.
    expect(BAND_INTERVALS.strong.min).toBe(STRONG_CONFIDENCE);
    expect(BAND_INTERVALS.weak.max).toBe(STRONG_CONFIDENCE);
    expect(BAND_INTERVALS.low.max).toBe(THRESHOLD);
  });
});

describe("classify() — confidence mechanics", () => {
  it("emits exactly 0.8 at the strong boundary (no floating-point drift)", () => {
    // 0.7 + 0.1 corroborations would raw-compute to 0.7999…; the hundredth
    // rounding in cueConfidence must land it on the lattice value.
    const decision = classify(input("What if the search ranked by recency?"), CFG);
    expect(decision.confidence).toBe(0.8);
  });

  it("never emits a confidence inside the 0.62–0.65 declaration gap", () => {
    const tiers: CueTier[] = ["strong", "weak", "hint"];
    for (const tier of tiers) {
      for (let corroborations = 0; corroborations <= 5; corroborations++) {
        const confidence = cueConfidence(tier, corroborations);
        const inGap = confidence >= BAND_INTERVALS.low.max && confidence < BAND_INTERVALS.weak.min;
        expect(inGap, `${tier} + ${corroborations} → ${confidence}`).toBe(false);
      }
    }
  });

  it("computes corroboration scores from the tier table, capped at 1", () => {
    expect(cueConfidence("strong", 0)).toBe(CUE_TIER_SCORE.strong);
    expect(cueConfidence("hint", 1)).toBe(0.6);
    expect(cueConfidence("hint", 2)).toBe(0.7);
    expect(cueConfidence("weak", 1)).toBe(0.8);
    expect(cueConfidence("strong", 3)).toBe(1); // capped
  });

  it("moves the weak/low boundary with the configured threshold", () => {
    expect(confidenceBand(0.7, THRESHOLD)).toBe("weak");
    expect(confidenceBand(0.7, 0.75)).toBe("low");
    expect(confidenceBand(0.76, 0.75)).toBe("weak");
    expect(confidenceBand(0.8, 0.75)).toBe("strong");
  });

  it("is deterministic — identical input yields an identical decision", () => {
    const first = classify(input("Met Anna about the pricing rewrite"), CFG);
    const second = classify(input("Met Anna about the pricing rewrite"), CFG);
    expect(second).toEqual(first);
  });

  it("caps confidence at 1 for heavily corroborated types", () => {
    const decision = classify(input("Deadline ABC-123 kickoff: ship date for the sprint"), CFG);
    expect(decision.type).toBe("project");
    expect(decision.confidence).toBe(1);
  });
});

describe("classify() — blank input", () => {
  it.each(["", "   ", "\n\t "])("rejects blank input %j instead of inventing a type", (text) => {
    expect(() => classify(input(text), CFG)).toThrow(CaptureError);
  });

  it.each(["", " \n\t"])("capture() rejects blank input %j before any port runs", async (text) => {
    const ports = makePorts();
    await expect(capture(input(text), CFG, ports)).rejects.toThrow(CaptureError);
    expect(ports.classify).not.toHaveBeenCalled();
    expect(ports.enqueueInbox).not.toHaveBeenCalled();
    expect(ports.writeTemplatedNote).not.toHaveBeenCalled();
  });
});
