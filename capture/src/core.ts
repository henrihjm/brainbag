/**
 * Capture-core contracts: the types every pipeline stage speaks, and the
 * capture() orchestration skeleton that composes them.
 *
 * capture() owns only flow control — classify → confidence gate → dedupe →
 * append/create, with inbox triage for low confidence and for cross-type
 * matches. Every side effect (store reads and writes) sits behind the
 * CapturePorts seam so sibling PRs — classifier, templates, dedupe, inbox,
 * store writer — implement one port each without touching the flow.
 */

import type { Config } from "./config.js";

/** The four taxonomy entry points a capture can file into. */
export type NoteType = "person" | "project" | "journal" | "idea";

/** How the capture text arrived — drives the provenance line. */
export type CaptureSource = "argv" | "clipboard" | "stdin" | "email";

export interface CaptureInput {
  /** Raw capture text. Callers trim before constructing; never empty. */
  text: string;
  source: CaptureSource;
  /** Email provenance — set only when source is "email". */
  sender?: string;
  /** ISO 8601 received-at timestamp for email captures. */
  receivedAt?: string;
}

export interface FilingDecision {
  type: NoteType;
  /** 0..1; below the config threshold → inbox. */
  confidence: number;
  /** Machine-readable reasons, e.g. ["cue: met with", "name-bigram: Anna"]. */
  evidence: string[];
}

export interface CaptureResult {
  /** Store-relative .md path written. */
  path: string;
  action: "created" | "appended" | "inboxed";
  permalink: string;
  elapsedMs: number;
}

/** Raised for contract violations in the capture flow itself. */
export class CaptureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CaptureError";
  }
}

/** A note already in the store that dedupe matched. */
export interface ExistingNote {
  /** Store-relative path of the matched note. */
  path: string;
  permalink: string;
  title: string;
  type: NoteType;
}

/** What a write port produced — capture() adds action and timing. */
export interface WroteNote {
  /** Store-relative .md path. */
  path: string;
  permalink: string;
}

/**
 * The side-effect seam around the capture flow. The classifier is the one
 * pure port; the rest touch the store and are async.
 */
export interface CapturePorts {
  /** Deterministic heuristics — no network, no model, no daemon. */
  classify(input: CaptureInput, cfg: Config): FilingDecision;
  /** Write the capture into cfg.store.inbox as a type:capture note. */
  enqueueInbox(input: CaptureInput, decision: FilingDecision, cfg: Config): Promise<WroteNote>;
  /** Dedupe lookup: exact permalink match or title similarity ≥ cfg.filing.dedupeSimilarity. */
  findExistingNote(input: CaptureInput, decision: FilingDecision, cfg: Config): Promise<ExistingNote | null>;
  /** Append the capture as an observation on the matched note. */
  appendToNote(existing: ExistingNote, input: CaptureInput, decision: FilingDecision, cfg: Config): Promise<WroteNote>;
  /** Render the per-type template and write the new note. */
  writeTemplatedNote(input: CaptureInput, decision: FilingDecision, cfg: Config): Promise<WroteNote>;
}

function isConfidence(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Orchestrate one capture. Never writes to the store itself — every write
 * goes through a port — so the flow is testable with stub ports and the
 * five-second budget applies to this whole call.
 */
export async function capture(
  input: CaptureInput,
  cfg: Config,
  ports: CapturePorts,
): Promise<CaptureResult> {
  const startedAt = performance.now();

  if (input.text.trim().length === 0) {
    throw new CaptureError("capture text is empty — nothing to classify or file");
  }

  const decision = ports.classify(input, cfg);
  if (!isConfidence(decision.confidence)) {
    throw new CaptureError(
      `classifier returned confidence ${String(decision.confidence)}, outside 0..1 — ` +
        "classify() must honor the FilingDecision contract",
    );
  }

  // Below the threshold the filing is a guess; land it in the inbox for
  // triage instead of risking a misfile (spec: confidence-gated filing).
  if (decision.confidence < cfg.filing.confidenceThreshold) {
    return finish(startedAt, await ports.enqueueInbox(input, decision, cfg), "inboxed");
  }

  const existing = cfg.filing.dedupe
    ? await ports.findExistingNote(input, decision, cfg)
    : null;

  if (existing !== null) {
    // AGENTS.md prefers updating an existing note over near-duplicates —
    // but only same-type. A cross-type match is ambiguous enough to route
    // to triage instead of auto-appending (spec: dedupe before creating).
    if (existing.type === decision.type) {
      return finish(startedAt, await ports.appendToNote(existing, input, decision, cfg), "appended");
    }
    return finish(startedAt, await ports.enqueueInbox(input, decision, cfg), "inboxed");
  }

  return finish(startedAt, await ports.writeTemplatedNote(input, decision, cfg), "created");
}

function finish(startedAt: number, wrote: WroteNote, action: CaptureResult["action"]): CaptureResult {
  return {
    path: wrote.path,
    action,
    permalink: wrote.permalink,
    elapsedMs: performance.now() - startedAt,
  };
}
