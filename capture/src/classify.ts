/**
 * Deterministic heuristics classifier — the one pure port on CapturePorts.
 *
 * Scoring model: each taxonomy entry owns a cue table; every cue is a regex
 * with a tier (strong 0.85 / weak 0.70 / hint 0.50). A type's confidence is
 * its strongest matched tier plus a +0.10 corroboration bonus per additional
 * matched cue, capped at 1.0 and rounded to hundredths. The scorer therefore
 * only ever emits the fixed lattice {0.5, 0.6, 0.7, 0.8, 0.85, 0.9, 0.95,
 * 1.0} — never a value inside the 0.62–0.65 declaration gap, so the spec's
 * fixture intervals (strong [0.8, 1], weak [0.65, 0.8), low [0, 0.62)) stay
 * total over everything the scorer can produce.
 *
 * Deterministic and offline: no network, no model, no daemon (spec: local
 * heuristics classifier). The classifier only scores — the confidence gate
 * (file vs. inbox) lives in capture(), which reads cfg.filing.confidence-
 * Threshold. Ties between types resolve by the fixed person < project <
 * journal < idea order (stable sort), including the all-zero tie.
 */

import type { Config } from "./config.js";
import { CaptureError, type CaptureInput, type FilingDecision, type NoteType } from "./core.js";

/** Score contributed by the strongest matched cue of a type, by tier. */
export const CUE_TIER_SCORE = { strong: 0.85, weak: 0.7, hint: 0.5 } as const;

/** Bonus per additional matched cue beyond the strongest one. */
export const CORROBORATION_BONUS = 0.1;

/** Confidence at or above this files directly (spec: strong evidence ≥ 0.8). */
export const STRONG_CONFIDENCE = 0.8;

export type CueTier = keyof typeof CUE_TIER_SCORE;

/** How a confidence reads against the filing threshold: strong files, weak files with a flag, low inboxes. */
export type ConfidenceBand = "strong" | "weak" | "low";

const TIER_RANK: Record<CueTier, number> = { hint: 0, weak: 1, strong: 2 };

/**
 * Confidence from the strongest matched cue tier plus corroboration. Rounded
 * to hundredths so floating-point drift (0.7 + 0.1 → 0.7999…) can never push
 * a value across the 0.8 strong boundary or into the declaration gap.
 */
export function cueConfidence(bestTier: CueTier, corroborations: number): number {
  const raw = CUE_TIER_SCORE[bestTier] + CORROBORATION_BONUS * Math.max(0, corroborations);
  return Math.round(Math.min(1, raw) * 100) / 100;
}

/**
 * Route a confidence into its band: strong files directly, weak files with a
 * surfaced flag (the capture CLI prints it for the 0.65–0.79 territory), low
 * enqueues to the inbox. The weak/low boundary is the configured threshold,
 * so `confidenceBand(0.7, 0.75)` is "low" under a stricter config.
 */
export function confidenceBand(confidence: number, threshold: number): ConfidenceBand {
  if (confidence >= STRONG_CONFIDENCE) return "strong";
  if (confidence >= threshold) return "weak";
  return "low";
}

/** A cue reports its evidence strings for a text; an empty array means no match. */
type CueDetector = (text: string) => string[];

interface Cue {
  readonly tier: CueTier;
  readonly detect: CueDetector;
}

/** A phrase cue fires at most once; the evidence label is the canonical phrase. */
function phrase(tier: CueTier, pattern: RegExp, label: string): Cue {
  return { tier, detect: (text) => (pattern.test(text) ? [label] : []) };
}

/** A word-list cue captures each distinct matched word, lowercased. */
function words(tier: CueTier, pattern: RegExp, prefix: string): Cue {
  return {
    tier,
    detect: (text) =>
      [...text.matchAll(pattern)].flatMap((m) =>
        m[0] === undefined ? [] : [`${prefix}: ${m[0].toLowerCase()}`],
      ),
  };
}

/** A match cue captures the matched text verbatim (case-sensitive patterns). */
function matches(tier: CueTier, pattern: RegExp, prefix: string): Cue {
  return {
    tier,
    detect: (text) =>
      [...text.matchAll(pattern)].flatMap((m) => (m[0] === undefined ? [] : [`${prefix}: ${m[0]}`])),
  };
}

/**
 * Consecutive capitalized words — a probable full name. Pairs at the very
 * start of the text are skipped: there the first capital is sentence case
 * ("Met Anna about…" names no one), while mid-text pairs ("Anna Makivirta")
 * are exactly the signal. Only a hint — title-cased project names can trip it.
 */
function nameBigram(tier: CueTier): Cue {
  return {
    tier,
    detect: (text) =>
      [...text.matchAll(/\b[A-Z][a-z]+ [A-Z][a-z]+\b/g)].flatMap((m) =>
        m.index === 0 || m[0] === undefined ? [] : [`name-bigram: ${m[0]}`],
      ),
  };
}

/**
 * The cue tables, one per taxonomy entry. One cue per distinct signal —
 * overlapping patterns ("met" vs "met with") would double-count
 * corroboration for the same evidence.
 */
const CUES: Record<NoteType, readonly Cue[]> = {
  person: [
    // Strong — an explicit encounter with someone.
    phrase("strong", /\bmet\b/i, "cue: met"),
    phrase("strong", /\btalked (?:to|with)\b/i, "cue: talked"),
    phrase("strong", /\bspoke (?:to|with)\b/i, "cue: spoke"),
    phrase("strong", /\b(?:breakfast|lunch|coffee|dinner) with\b/i, "cue: meal with"),
    phrase("strong", /\b1:1 with\b/i, "cue: 1:1"),
    // Weak — a relationship noun: someone in the user's circle.
    words(
      "weak",
      /\b(?:colleague|coworker|manager|boss|teammate|friend|partner|wife|husband|brother|sister|mom|dad|mother|father|daughter|son|cousin|aunt|uncle|mentor|coach)\b/gi,
      "relationship",
    ),
    // Hints — third-person pronouns and full-name shapes.
    words("hint", /\b(?:she|he|her|his|him|they)\b/gi, "pronoun"),
    nameBigram("hint"),
  ],
  project: [
    // Strong — ticket keys and project ceremonies/dates.
    matches("strong", /\b[A-Z][A-Z0-9]+-\d+\b/g, "ticket"),
    phrase("strong", /\bdeadline\b/i, "cue: deadline"),
    phrase("strong", /\b(?:kickoff|standup|retro)\b/i, "cue: ceremony"),
    phrase("strong", /\b(?:ship|release) date\b/i, "cue: ship date"),
    // Weak — project vocabulary.
    phrase("weak", /\bproject\b/i, "cue: project"),
    phrase("weak", /\b(?:rewrit(?:e|ing|ten)|rewote)\b/i, "cue: rewrite"),
    phrase("weak", /\bmigrat(?:e|ed|ing|ion)\b/i, "cue: migration"),
    phrase("weak", /\brefactor(?:ed|ing)?\b/i, "cue: refactor"),
    phrase("weak", /\blaunch(?:ed|ing)?\b/i, "cue: launch"),
    phrase("weak", /\brollout\b/i, "cue: rollout"),
    phrase("weak", /\bbeta\b/i, "cue: beta"),
    phrase("weak", /\bsprint\b/i, "cue: sprint"),
    phrase("weak", /\broadmap\b/i, "cue: roadmap"),
    phrase("weak", /\bbacklog\b/i, "cue: backlog"),
    // Hints — delivery chatter.
    phrase("hint", /\bship(?:ped|ing)?\b/i, "cue: ship"),
    phrase("hint", /\bdemo\b/i, "cue: demo"),
    phrase("hint", /\bdeploy(?:ed|ing)?\b/i, "cue: deploy"),
    phrase("hint", /\bmerged\b/i, "cue: merged"),
    phrase("hint", /\bPRs?\b/, "cue: PR"),
  ],
  journal: [
    // Strong — an explicit date or the journal/diary frame.
    matches("strong", /\b\d{4}-\d{2}-\d{2}\b/g, "date-cue"),
    phrase("strong", /\b(?:journal|diary)\b/i, "cue: journal"),
    // Weak — day anchors and first-person reflection.
    phrase("weak", /\b(?:today|tonight)\b/i, "cue: today"),
    phrase("weak", /\byesterday\b/i, "cue: yesterday"),
    phrase("weak", /\bthis (?:morning|afternoon|evening)\b/i, "cue: time of day"),
    phrase("weak", /\blast night\b/i, "cue: last night"),
    phrase("weak", /\bi (?:feel|felt)\b/i, "cue: i feel"),
    phrase("weak", /\bi (?:think|noticed|realized|learned)\b/i, "cue: i reflected"),
    // Hints — mood words.
    words(
      "hint",
      /\b(?:grateful|tired|exhausted|frustrated|proud|anxious|energized)\b/gi,
      "mood",
    ),
  ],
  idea: [
    // Strong — the user labelled it themselves.
    phrase("strong", /\bidea:/i, "cue: idea:"),
    phrase("strong", /\bnote to self\b/i, "cue: note to self"),
    // Weak — explicit musing forms and a trailing question.
    phrase("weak", /\bwhat if\b/i, "cue: what if"),
    phrase("weak", /\bhow about\b/i, "cue: how about"),
    phrase("weak", /\bi wonder\b/i, "cue: i wonder"),
    phrase("weak", /\bsomeday\b/i, "cue: someday"),
    phrase("weak", /\bwould be nice\b/i, "cue: would be nice"),
    phrase("weak", /\?\s*$/, "question-form: ?"),
    // Hints — curiosity vocabulary.
    phrase("hint", /\b(?:maybe|perhaps)\b/i, "cue: maybe"),
    phrase("hint", /\b(?:look|dig) into\b/i, "cue: look into"),
    phrase("hint", /\bcheck out\b/i, "cue: check out"),
    phrase("hint", /\bexplor(?:e|ed|ing)\b/i, "cue: explore"),
    phrase("hint", /\bconsider(?:ed|ing)?\b/i, "cue: consider"),
  ],
};

const NOTE_TYPES: readonly NoteType[] = ["person", "project", "journal", "idea"];

interface TypeScore {
  readonly type: NoteType;
  confidence: number;
  evidence: string[];
}

/** Score one type: strongest matched tier + corroboration over distinct cues. */
function scoreType(text: string, cues: readonly Cue[]): { confidence: number; evidence: string[] } {
  const evidence: string[] = [];
  let bestTier: CueTier | undefined;
  let matched = 0;
  for (const cue of cues) {
    const hits = cue.detect(text);
    if (hits.length === 0) continue;
    matched += 1;
    evidence.push(...hits);
    if (bestTier === undefined || TIER_RANK[cue.tier] > TIER_RANK[bestTier]) bestTier = cue.tier;
  }
  if (bestTier === undefined || matched === 0) return { confidence: 0, evidence: [] };
  return { confidence: cueConfidence(bestTier, matched - 1), evidence };
}

/**
 * Classify one capture: pure, deterministic, offline. Returns the winning
 * type with its confidence and the machine-readable evidence that produced
 * it; the confidence gate in capture() decides file vs. inbox.
 *
 * Blank text is a contract violation (CaptureInput.text is never empty) and
 * throws CaptureError — inventing a type or filing an empty note would both
 * be dishonest.
 */
export function classify(input: CaptureInput, _cfg: Config): FilingDecision {
  if (input.text.trim().length === 0) {
    throw new CaptureError("capture text is empty — nothing to classify");
  }

  const scored: TypeScore[] = NOTE_TYPES.map((type) => {
    const { confidence, evidence } = scoreType(input.text, CUES[type]);
    return { type, confidence, evidence };
  });

  // Stable sort: equal scores keep NOTE_TYPES order — the documented
  // person < project < journal < idea tiebreak.
  scored.sort((a, b) => b.confidence - a.confidence);

  const best = scored[0];
  if (best === undefined) {
    throw new CaptureError("classifier produced no type scores");
  }
  return { type: best.type, confidence: best.confidence, evidence: best.evidence };
}
