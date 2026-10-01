// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { NoteDetail, NoteSummary } from "./types.js";
import type { Vault } from "./vault.js";
import { searchNotes } from "./search.js";

// Recall: tokenized search and per-permalink reads over the vault index.

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

export class RecallError extends Error {
  constructor(
    readonly status: 400,
    message: string,
  ) {
    super(message);
    this.name = "RecallError";
  }
}

/** `?limit=` — integer 1..MAX_LIMIT, defaulting to DEFAULT_LIMIT. */
export function parseLimit(raw: string | null): number {
  if (raw === null || raw === "") return DEFAULT_LIMIT;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed) || String(parsed) !== raw) {
    throw new RecallError(400, "limit must be an integer");
  }
  if (parsed < 1 || parsed > MAX_LIMIT) {
    throw new RecallError(400, `limit must be between 1 and ${MAX_LIMIT}`);
  }
  return parsed;
}

/** Search over titles, permalinks, and bodies. A miss returns []. */
export async function searchVault(
  vault: Vault,
  query: string,
  limit: number,
  nowMs: number = Date.now(),
): Promise<NoteSummary[]> {
  const index = await vault.scanIndex();
  return searchNotes(index.notes, query, limit, nowMs);
}

/** Full note content for the reader view; undefined when the permalink is unknown. */
export async function recallDetail(
  vault: Vault,
  permalink: string,
): Promise<NoteDetail | undefined> {
  const index = await vault.scanIndex();
  const note = index.byPermalink.get(permalink);
  if (note === undefined) return undefined;
  const detail: NoteDetail = {
    permalink: note.permalink,
    title: note.title,
    filePath: note.absPath,
    markdown: note.body,
    created: note.createdIso,
    tags: note.tags,
  };
  if (note.sourceUrl !== undefined) detail.sourceUrl = note.sourceUrl;
  if (note.domain !== undefined) detail.domain = note.domain;
  return detail;
}
