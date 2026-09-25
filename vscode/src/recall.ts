import { access } from 'node:fs/promises';

import {
  ServerStartFailed,
  ToolFailed,
  UvxMissing,
  type McpClient,
  type RecentActivityItem,
  type SearchHit,
} from './store/mcpClient';
import { StorePathError, type StorePaths } from './store/storePaths';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How many hits a digest renders (search_notes returns its own ranked order). */
export const TOP_HITS_LIMIT = 5;

/** The one degraded-state hint every recall error carries (the wiring surface). */
export const WIRING_HINT =
  'Verify your setup with **Brainbag: Wire Workspace to Store** — it checks `uvx` ' +
  'and handshakes with the basic-memory server.';

// ---------------------------------------------------------------------------
// Request parsing (slash commands + followup prompts → one request shape)
// ---------------------------------------------------------------------------

export type RecallRequestKind = 'search' | 'recent' | 'capture' | 'open' | 'usage';

export interface RecallRequest {
  kind: RecallRequestKind;
  /** Query text for `search`; empty otherwise. */
  query: string;
}

/** The followup prompts the participant suggests (kept parseable, lowercase). */
export const OPEN_NOTE_PROMPT = 'open note';
export const CAPTURE_PROMPT = 'capture current selection';

/**
 * Maps a chat prompt + declared slash command onto one request shape.
 *
 * With a declared slash command, hosts pass the remaining text as `prompt`
 * and the command name as `command`; the literal command word is stripped
 * defensively in case a host leaves it in. Without a command, the two
 * followup prompts are recognized verbatim; anything else is a search.
 */
export function parseRecallRequest(prompt: string, command?: string): RecallRequest {
  const text = prompt.trim();
  if (command) {
    const withoutCommand = stripCommandWord(text, command);
    if (command === 'recent') return { kind: 'recent', query: '' };
    if (command === 'capture') return { kind: 'capture', query: '' };
    if (command === 'search') {
      return withoutCommand ? { kind: 'search', query: withoutCommand } : { kind: 'usage', query: '' };
    }
  }
  const lowered = text.toLowerCase();
  if (lowered === OPEN_NOTE_PROMPT) return { kind: 'open', query: '' };
  if (lowered === CAPTURE_PROMPT) return { kind: 'capture', query: '' };
  if (!text) return { kind: 'usage', query: '' };
  return { kind: 'search', query: text };
}

function stripCommandWord(text: string, command: string): string {
  const lowered = text.toLowerCase();
  return lowered === command || lowered.startsWith(`${command} `)
    ? text.slice(command.length).trim()
    : text;
}

// ---------------------------------------------------------------------------
// Digest shape — one result both chat surfaces consume
// ---------------------------------------------------------------------------

export interface RecallDigest {
  /** Markdown chunks, in stream order. */
  markdown: string[];
  /** The hits backing the digest, in order. */
  hits: SearchHit[];
  /**
   * Absolute note paths aligned with `hits` — null when the note could not
   * be resolved on disk. Consumers attach clickable references per hit.
   */
  hitPaths: (string | null)[];
}

/** First non-empty line, capped — the excerpt shown under a hit's title. */
export function excerptForQuote(content: string, maxChars = 200): string {
  const firstLine = content.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? '';
  return firstLine.length <= maxChars ? firstLine : `${firstLine.slice(0, maxChars)}…`;
}

/** Deduplicated `[[wikilinks]]` from the note content, excluding the note itself. */
export function wikilinksIn(content: string, selfPermalink?: string): string[] {
  const links: string[] = [];
  const seen = new Set<string>();
  for (const match of content.matchAll(/\[\[([^\]]+?)\]\]/g)) {
    const target = match[1].trim();
    // Wikilink resolution is case-insensitive upstream — dedupe on the
    // lowered name while keeping the first-seen casing.
    const key = target.toLowerCase();
    if (target && key !== selfPermalink?.toLowerCase() && !seen.has(key)) {
      seen.add(key);
      links.push(target);
    }
  }
  return links;
}

/** Category tokens from `- [category] text` observation lines, in order. */
export function categoriesIn(observations: string[]): string[] {
  const categories: string[] = [];
  for (const line of observations) {
    const match = /^- \[(.+?)\]/.exec(line);
    const category = match?.[1]?.trim();
    if (category && !categories.includes(category)) categories.push(category);
  }
  return categories;
}

export function buildSearchDigest(query: string, hits: SearchHit[]): RecallDigest {
  if (hits.length === 0) {
    return {
      markdown: [`No notes matched **${query}** — try different keywords, or run \`/recent\` to browse what's in the store.`],
      hits: [],
      hitPaths: [],
    };
  }
  const chunks = [`Found ${hits.length} note${hits.length === 1 ? '' : 's'} matching **${query}**:`];
  for (const hit of hits) {
    const where = hit.folder ? `${hit.folder}/${permalinkStem(hit.permalink)}` : permalinkStem(hit.permalink);
    const categories = categoriesIn(hit.observations);
    const links = wikilinksIn(hit.excerpt, hit.permalink);
    const lines = [
      '',
      `### ${hit.title || hit.permalink}`,
      `\`${where}\`${categories.length ? ` · ${categories.join(' · ')}` : ''}`,
      '',
      `> ${excerptForQuote(hit.excerpt)}`,
    ];
    if (links.length > 0) lines.push('', `Links: ${links.map((link) => `[[${link}]]`).join(' · ')}`);
    chunks.push(lines.join('\n'));
  }
  return { markdown: chunks, hits, hitPaths: [] };
}

/** Recent rows render like hits so references and followups align. */
export function buildRecentDigest(items: RecentActivityItem[]): RecallDigest {
  if (items.length === 0) {
    return {
      markdown: ["Nothing in the store yet — capture something with **Brainbag: Capture Selection as Note**."],
      hits: [],
      hitPaths: [],
    };
  }
  const rows = items.map((item, index) => {
    const day = item.at.slice(0, 10);
    return `${index + 1}. **${item.title || item.permalink}** — \`${item.permalink}\`${day ? ` · ${day}` : ''}`;
  });
  const pseudoHits: SearchHit[] = items.map((item) => ({
    permalink: item.permalink,
    title: item.title,
    excerpt: '',
    folder: '',
    observations: [],
  }));
  return {
    markdown: ['Recently updated in your store:', '', ...rows],
    hits: pseudoHits,
    hitPaths: [],
  };
}

export function buildUsageDigest(): RecallDigest {
  return {
    markdown: [
      "I search your basic-memory knowledge store. Try `@brainbag` + a query, or use `/search <query>`, `/recent`, and `/capture`.",
    ],
    hits: [],
    hitPaths: [],
  };
}

export function buildCaptureAnnouncement(): RecallDigest {
  return {
    markdown: [
      'Capturing your selection as a note — pick a title in the prompt that opens. ' +
        'The note gets a source block linking back to the code.',
    ],
    hits: [],
    hitPaths: [],
  };
}

export function buildCaptureUnavailableDigest(): RecallDigest {
  return {
    markdown: [
      "Capture isn't wired up in this build yet — it ships with the capture surface. " +
        "Meanwhile, **Brainbag: Search Notes** finds related notes.",
    ],
    hits: [],
    hitPaths: [],
  };
}

export function buildOpenDigest(hit: SearchHit, openedPath: string): RecallDigest {
  return {
    markdown: [
      `Opened **${hit.title || hit.permalink}** — capture related insights with **Brainbag: Capture Selection as Note**.`,
    ],
    hits: [hit],
    hitPaths: [openedPath],
  };
}

export function buildOpenNoHitDigest(): RecallDigest {
  return {
    markdown: [
      "Search first — ask `@brainbag` + a query, then **Open the top note** opens the best hit.",
    ],
    hits: [],
    hitPaths: [],
  };
}

export function buildOpenMissDigest(permalink: string): RecallDigest {
  return {
    markdown: [
      `Couldn't find the file for \`${permalink}\` — it may have been renamed. Try searching again.`,
    ],
    hits: [],
    hitPaths: [],
  };
}

// ---------------------------------------------------------------------------
// Error copy — typed errors become calm inline chat errors, never stack traces
// ---------------------------------------------------------------------------

export function describeStoreError(err: unknown): string {
  if (err instanceof UvxMissing) {
    return `**Brainbag can't reach the knowledge store** — ${err.message}\n\n${err.hint}\n\n${WIRING_HINT}`;
  }
  if (err instanceof ServerStartFailed) {
    return `**Brainbag couldn't start the basic-memory server** — ${err.message}\n\n${WIRING_HINT}`;
  }
  if (err instanceof ToolFailed) {
    return `**Brainbag's store request failed** — ${err.message}\n\n${WIRING_HINT}`;
  }
  if (err instanceof StorePathError) {
    return (
      `**The knowledge store isn't available** — ${err.message}\n\n` +
      'Check the `brainbag.storePath` setting (absolute path; default `~/basic-memory`).'
    );
  }
  const message = err instanceof Error ? err.message : String(err);
  return `**Brainbag hit an unexpected error** — ${message}\n\n${WIRING_HINT}`;
}

/** Non-chat surfaces (window messages) render plain text — strip the markdown. */
export function plainText(markdown: string): string {
  return markdown.replace(/\*\*/g, '').replace(/`/g, '');
}

// ---------------------------------------------------------------------------
// Reference resolution — permalinks → files that actually exist on disk
// ---------------------------------------------------------------------------

/**
 * The note stem a server permalink ends with. Live permalinks are
 * project-prefixed (`main/engineering/auth-rate-limiting`); store-relative
 * paths are folder + stem.
 */
export function permalinkStem(permalink: string): string {
  return permalink.slice(permalink.lastIndexOf('/') + 1);
}

/**
 * Resolves each hit's permalink to an absolute .md path, or null.
 *
 * The store index is the source of truth: the folder-scoped path wins over
 * the stem fallback, so same-stem notes in different folders stay correct.
 * recent_activity rows carry no folder, which is what the stem fallback
 * covers. A broken store path propagates — recall digests without their
 * references are confusing, and the calm configuration error is the honest
 * response.
 */
export async function resolveHitPaths(storePaths: StorePaths, hits: SearchHit[]): Promise<(string | null)[]> {
  const index = await storeIndex(storePaths);
  return hits.map((hit) => {
    const stem = permalinkStem(hit.permalink);
    const scoped = hit.folder ? `${hit.folder}/${stem}` : stem;
    return (
      index.byPath.get(`${scoped}.md`) ??
      index.byPath.get(`${scoped}.markdown`) ??
      index.byStem.get(stem) ??
      null
    );
  });
}

/** storeRelativePath and extension-stripped stem → absolute path. */
interface StoreIndex {
  byPath: Map<string, string>;
  byStem: Map<string, string>;
}

async function storeIndex(storePaths: StorePaths): Promise<StoreIndex> {
  const notes = await storePaths.listNotes();
  const byPath = new Map<string, string>();
  const byStem = new Map<string, string>();
  for (const note of notes) {
    if (!byPath.has(note.storeRelativePath)) byPath.set(note.storeRelativePath, note.absolutePath);
    const stem = note.fileName.slice(0, note.fileName.lastIndexOf('.'));
    if (stem && !byStem.has(stem)) byStem.set(stem, note.absolutePath);
  }
  return { byPath, byStem };
}

/** Whether a resolved path is actually readable before offering it to open. */
export async function fileExists(absolutePath: string): Promise<boolean> {
  try {
    await access(absolutePath);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// The engine — the one place either surface talks to the client for recall
// ---------------------------------------------------------------------------

export interface RecallDeps {
  /** The MCP client to speak to (the per-window shared instance in production). */
  client: () => McpClient;
  /** The store path resolver for reference resolution. */
  storePaths: () => StorePaths;
}

/** Ranked search through MCP, rendered as a digest with resolved references. */
export async function searchRecall(deps: RecallDeps, query: string): Promise<RecallDigest> {
  const hits = await deps.client().searchNotes(query, TOP_HITS_LIMIT);
  const digest = buildSearchDigest(query, hits);
  digest.hitPaths = await resolveHitPaths(deps.storePaths(), digest.hits);
  return digest;
}

/** `recent_activity` through MCP, rendered as a digest with resolved references. */
export async function recentRecall(deps: RecallDeps): Promise<RecallDigest> {
  const items = await deps.client().recentActivity(TOP_HITS_LIMIT);
  const digest = buildRecentDigest(items);
  digest.hitPaths = await resolveHitPaths(deps.storePaths(), digest.hits);
  return digest;
}

/** Resolves one hit to a readable file — the followup "open note" path. */
export async function findReadableNotePath(deps: RecallDeps, hit: SearchHit): Promise<string | null> {
  const [resolved] = await resolveHitPaths(deps.storePaths(), [hit]);
  if (!resolved || !(await fileExists(resolved))) return null;
  return resolved;
}
