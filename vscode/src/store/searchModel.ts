// Pure search model for `brainbag.searchStore`: shapes search_notes hits into
// Quick Pick previews, funnels the shared client's typed errors into calm
// outcomes, and resolves a hit back to its file on disk. No `vscode` import —
// everything unit-tests in plain node with a mocked McpClient.
import * as path from 'node:path';

import type { McpClient, SearchHit } from './mcpClient';
import { ServerStartFailed, ToolFailed, UvxMissing } from './mcpClient';
import type { NoteFileInfo } from './storePaths';

/** Per-query result cap — a Quick Pick page, not the whole store. */
export const SEARCH_LIMIT = 20;

/** One row of the search Quick Pick (title, excerpt, permalink per the spec). */
export interface SearchPreview {
  label: string;
  description: string;
  detail: string;
  permalink: string;
  folder: string;
}

export type SearchOutcome =
  | { ok: true; hits: SearchHit[] }
  | { ok: false; reason: 'uvx-missing' | 'server-start' | 'tool'; message: string; hint?: string };

/**
 * Calls the shared client's `searchNotes` (trimmed query, capped results) and
 * maps every failure onto the calm outcome union — the command layer renders
 * it as a notice row, never a modal.
 */
export async function fetchSearchHits(
  client: Pick<McpClient, 'searchNotes'>,
  query: string,
): Promise<SearchOutcome> {
  const trimmed = query.trim();
  if (!trimmed) return { ok: true, hits: [] };
  try {
    return { ok: true, hits: await client.searchNotes(trimmed, SEARCH_LIMIT) };
  } catch (err) {
    if (err instanceof UvxMissing) {
      return { ok: false, reason: 'uvx-missing', message: err.message, hint: err.hint };
    }
    if (err instanceof ServerStartFailed) {
      return { ok: false, reason: 'server-start', message: err.message };
    }
    if (err instanceof ToolFailed) {
      return { ok: false, reason: 'tool', message: err.message };
    }
    return { ok: false, reason: 'tool', message: errorMessage(err) };
  }
}

export function toSearchPreviews(hits: SearchHit[]): SearchPreview[] {
  const seen = new Set<string>();
  const previews: SearchPreview[] = [];
  for (const hit of hits) {
    const key = hit.permalink || hit.title;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    previews.push({
      label: hit.title || hit.permalink || '(untitled note)',
      description: hit.permalink || hit.folder || 'basic-memory',
      detail: excerptDetail(hit.excerpt),
      permalink: hit.permalink,
      folder: hit.folder,
    });
  }
  return previews;
}

/** The notice row rendered when a search fails; never a modal. */
export function searchNotice(outcome: Extract<SearchOutcome, { ok: false }>): { label: string; detail: string } {
  const detail =
    outcome.hint ??
    (outcome.reason === 'tool'
      ? 'The basic-memory server answered with an error — try another query.'
      : 'The basic-memory server could not be started — check the Brainbag output for details.');
  return { label: `$(warning) ${outcome.message}`, detail };
}

export function excerptDetail(excerpt: string, max = 140): string {
  const flat = excerpt.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1)}…`;
}

/**
 * Maps a server permalink back to the note file on disk via the StorePaths
 * index: exact store-relative path first, then bare file name, then a
 * folder-qualified suffix (permalinks may carry a folder prefix).
 */
export function findNoteForPermalink(notes: NoteFileInfo[], permalink: string): NoteFileInfo | undefined {
  const wanted = permalink.trim().toLowerCase();
  if (!wanted) return undefined;
  for (const note of notes) {
    if (relativeWithoutSuffix(note.storeRelativePath) === wanted) return note;
  }
  for (const note of notes) {
    if (relativeWithoutSuffix(note.fileName) === wanted) return note;
  }
  for (const note of notes) {
    if (relativeWithoutSuffix(note.storeRelativePath).endsWith(`/${wanted}`)) return note;
  }
  return undefined;
}

/** The note-file path for a SearchHit's folder — absolute on disk, or undefined. */
export function resolveHitPath(notes: NoteFileInfo[], hit: SearchHit): string | undefined {
  const note = findNoteForPermalink(notes, hit.permalink || hit.title);
  return note?.absolutePath ?? undefined;
}

function relativeWithoutSuffix(relative: string): string {
  return path.posix.join('/', relative).replace(/\.(?:md|markdown)$/i, '').toLowerCase();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
