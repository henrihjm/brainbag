import type { Note } from '../types/vault.js';
import type { NoteStore } from '../store/noteStore.js';
import { inFolder } from './folder.js';

/**
 * Digest content builder — the one renderer the /digest preview and the
 * scheduler PR's cron poster both call. Deterministic: same store, window,
 * and clock in, same Markdown out. No LLM in the loop (spec trade-off
 * callout).
 */

export const DEFAULT_DIGEST_WINDOW_DAYS = 7;
export const DEFAULT_DIGEST_LIMIT = 10;

export interface DigestBuildOptions {
  /** Store-relative folder the digest covers. */
  folder: string;
  /** How far back the window reaches, in days. */
  windowDays: number;
  /** End of the window; defaults to now (tests inject a fixed clock). */
  now?: Date;
  /** Cap on listed notes; older notes in the window are counted, not listed. */
  limit?: number;
}

export interface DigestResult {
  /** The post content, ready for a channel message or preview reply. */
  markdown: string;
  /** Notes listed, newest first (after the cap). */
  included: Note[];
  /** Notes in the window beyond the cap. */
  omitted: number;
  windowDays: number;
  folder: string;
}

/**
 * Build the digest for one folder: notes touched within the window, newest
 * first, capped; an empty window renders the short "nothing new" line so a
 * silent schedule stays visibly alive (spec failure table).
 */
export async function buildDigest(
  store: NoteStore,
  options: DigestBuildOptions,
): Promise<DigestResult> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? DEFAULT_DIGEST_LIMIT;
  const windowStartMs =
    now.getTime() - options.windowDays * 24 * 60 * 60 * 1000;
  const all = await store.list();
  const inWindow = all
    .filter((note) => inFolder(note.path, options.folder))
    .filter((note) => note.updatedAt * 1000 >= windowStartMs)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path));
  const included = inWindow.slice(0, limit);
  const omitted = inWindow.length - included.length;
  const markdown = renderDigest(
    options.folder,
    options.windowDays,
    included,
    omitted,
  );
  return {
    markdown,
    included,
    omitted,
    windowDays: options.windowDays,
    folder: options.folder,
  };
}

function renderDigest(
  folder: string,
  windowDays: number,
  included: Note[],
  omitted: number,
): string {
  const days = windowDays === 1 ? 'day' : 'days';
  if (included.length === 0) {
    return `Nothing new in ${folder} in the last ${windowDays} ${days}.`;
  }
  const header = `**Digest — ${folder}** (last ${windowDays} ${days})`;
  const lines = included.map((note) => {
    const date = new Date(note.updatedAt * 1000).toISOString().slice(0, 10);
    return `- **${note.title}** — \`${note.path}\` — ${date}`;
  });
  const omission =
    omitted > 0
      ? `\n_…and ${omitted} older note${omitted === 1 ? '' : 's'} in this window omitted._`
      : '';
  return `${header}\n\n${lines.join('\n')}${omission}`;
}
