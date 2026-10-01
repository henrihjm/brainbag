// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { BmContractError } from "./errors";
import { defaultExecFile, toBmCommandError, type ExecFileFn } from "./exec";

/** One hit from `bm tool search-notes <q> --json` (0.23.x contract). */
export interface SearchNoteHit {
  title: string;
  score: number;
  permalink: string;
  file_path: string;
  content?: string;
  matched_chunk?: string;
}

/** The exact argv `bm tool search-notes` is invoked with — pinned by tests. */
export function searchNotesArgs(query: string): string[] {
  return ["tool", "search-notes", query, "--json"];
}

function snippet(stdout: string): string {
  const trimmed = stdout.trim();
  if (!trimmed) return "(empty output)";
  return trimmed.length > 160 ? `${trimmed.slice(0, 160)}…` : trimmed;
}

function mapHit(raw: unknown): SearchNoteHit {
  const rec = raw as Partial<SearchNoteHit> | null;
  if (
    !rec ||
    typeof rec.permalink !== "string" ||
    typeof rec.file_path !== "string"
  ) {
    throw new BmContractError(
      `search-notes result missing permalink/file_path: ${snippet(JSON.stringify(raw ?? null))}`,
    );
  }
  return {
    title:
      typeof rec.title === "string" && rec.title ? rec.title : rec.permalink,
    score: typeof rec.score === "number" ? rec.score : 0,
    permalink: rec.permalink,
    file_path: rec.file_path,
    content: typeof rec.content === "string" ? rec.content : undefined,
    matched_chunk:
      typeof rec.matched_chunk === "string" ? rec.matched_chunk : undefined,
  };
}

/**
 * Parse `search-notes` stdout against the 0.23.x contract. Fuzzy search totals
 * are unreliable — callers judge by the returned list, never by a count field.
 */
export function parseSearchNotes(stdout: string): SearchNoteHit[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new BmContractError(
      `search-notes printed non-JSON output: ${snippet(stdout)}`,
    );
  }
  const results = (parsed as { results?: unknown } | null)?.results;
  if (results === undefined || results === null) return [];
  if (!Array.isArray(results)) {
    throw new BmContractError(
      `search-notes "results" is not an array: ${snippet(stdout)}`,
    );
  }
  return results.map(mapHit);
}

/** Search the store: one exec of `bm tool search-notes <q> --json`. */
export async function searchNotes(
  bm: string,
  query: string,
  run: ExecFileFn = defaultExecFile,
): Promise<SearchNoteHit[]> {
  const args = searchNotesArgs(query);
  let stdout: string;
  try {
    ({ stdout } = await run(bm, args));
  } catch (err) {
    throw toBmCommandError(bm, args, err);
  }
  return parseSearchNotes(stdout);
}
