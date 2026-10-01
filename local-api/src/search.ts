// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { NoteSummary } from "./types.js";
import type { VaultNote } from "./vault.js";

// Tokenized full-text search over titles, permalinks, and bodies with
// recency-weighted ranking. Pure and deterministic: the same vault and query
// always produce the same ranking.

const TITLE_WEIGHT = 4;
const PERMALINK_WEIGHT = 3;
const BODY_WEIGHT = 1;
// A token's body occurrences past this add nothing — repetition depth is not
// relevance.
const BODY_MAX_HITS = 5;
// Recency half-life in days: a 30-day-old note counts roughly half as much
// as a fresh one.
const RECENCY_SCALE_DAYS = 30;

const SNIPPET_MAX = 180;

/** Accent-folded lowercase form used for all matching. */
export function foldText(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function tokenize(text: string): string[] {
  return foldText(text)
    .split(/[^a-z0-9]+/)
    .filter((token) => token !== "");
}

export function scoreNote(note: VaultNote, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const titleTokens = new Set(tokenize(note.title));
  const permalinkTokens = new Set(tokenize(note.permalink));
  const bodyCounts = new Map<string, number>();
  for (const token of tokenize(note.body)) {
    bodyCounts.set(token, (bodyCounts.get(token) ?? 0) + 1);
  }
  let score = 0;
  for (const token of tokens) {
    if (titleTokens.has(token)) score += TITLE_WEIGHT;
    if (permalinkTokens.has(token)) score += PERMALINK_WEIGHT;
    const hits = bodyCounts.get(token) ?? 0;
    if (hits > 0) score += Math.min(hits, BODY_MAX_HITS) * BODY_WEIGHT;
  }
  return score;
}

function recencyWeight(createdMs: number, nowMs: number): number {
  const ageDays = Math.max(0, (nowMs - createdMs) / 86_400_000);
  return 1 / (1 + ageDays / RECENCY_SCALE_DAYS);
}

/** Reader-facing snippet: first content lines of the body, markdown-stripped. */
export function snippetOf(body: string, max = SNIPPET_MAX): string {
  const cleaned = body
    .split("\n")
    .map((line) => line.replace(/^\s*(?:#+\s+|[-+*]\s+)/, ""))
    .filter((line) => line.trim() !== "" && !/^\s*>/.test(line))
    .join(" ")
    .replace(/[*`[\]#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned === "") return "";
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max).trimEnd()}\u2026`;
}

export function noteToSummary(note: VaultNote, score?: number): NoteSummary {
  const summary: NoteSummary = {
    permalink: note.permalink,
    title: note.title,
    created: note.createdIso,
    snippet: snippetOf(note.body),
  };
  if (note.sourceUrl !== undefined) summary.sourceUrl = note.sourceUrl;
  if (note.domain !== undefined) summary.domain = note.domain;
  if (score !== undefined) summary.score = score;
  return summary;
}

/**
 * Search the vault index. An empty/blank query returns the recency list
 * (what the panel shows on open); a non-empty query with no searchable
 * tokens (pure punctuation) and any miss return an empty array, never an
 * error.
 */
export function searchNotes(
  notes: VaultNote[],
  query: string,
  limit: number,
  nowMs: number,
): NoteSummary[] {
  const ranked = rankNotes(notes, query, nowMs);
  return ranked.slice(0, limit).map(({ note, score }) => noteToSummary(note, score));
}

interface RankedNote {
  note: VaultNote;
  score?: number;
}

function rankNotes(notes: VaultNote[], query: string, nowMs: number): RankedNote[] {
  const tokens = tokenize(query);
  if (query.trim() === "") {
    // Recency list for the panel's opening state.
    return [...notes]
      .sort(
        (a, b) =>
          b.createdMs - a.createdMs || a.permalink.localeCompare(b.permalink),
      )
      .map((note) => ({ note }));
  }
  if (tokens.length === 0) return [];
  const scored = notes
    .map((note) => ({
      note,
      score: scoreNote(note, tokens) * recencyWeight(note.createdMs, nowMs),
    }))
    .filter((entry) => entry.score > 0);
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.note.createdMs - a.note.createdMs ||
      a.note.permalink.localeCompare(b.note.permalink),
  );
  return scored;
}
