import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { parseNote, slugifyPermalink } from "./grammar.js";
import { listNotes } from "./store.js";

/**
 * In-memory recall index over the shared store.
 *
 * Built from a full BRAINBAG_STORE scan at startup and refreshed by the store
 * watcher (debounced rescan). v1 ranking is lexical — tf-idf over tokens plus
 * an exact title-phrase boost plus a recency tiebreak — with deterministic
 * ordering for a given store state. The flip to SQLite FTS5 is a scale
 * follow-up; nothing here persists an index format, so there is nothing to
 * migrate later.
 */

/** One document in the index — everything ranking and hit-building needs. */
export interface IndexedDoc {
  /** Path relative to the store root (sorted scan order). */
  relPath: string;
  /** Absolute path of the note file inside the store. */
  absolutePath: string;
  /** Frontmatter title, falling back to the file stem for frontmatter-less notes. */
  title: string;
  /** Frontmatter permalink, falling back to the slugified title. */
  permalink: string;
  /** Token → occurrence count for title + body text. */
  tokenCounts: Map<string, number>;
  /** Total token count of the document (tf denominator; 0 for an empty note). */
  totalTokens: number;
  /** Title folded for the exact title-phrase boost (non-alphanumerics → spaces). */
  titleFolded: string;
  /** Raw body lines (`\r`-stripped); body line i is file line `bodyStartLine + i`. */
  bodyLines: string[];
  /** 1-based file line of the first body line (frontmatter excluded). */
  bodyStartLine: number;
  /**
   * Recency source: frontmatter `modified`/`created`/`date` when parseable,
   * else the file mtime. Tiebreak signal only — never surfaced as recorded fact.
   */
  recencyMs: number;
}

/** One recall hit. `path` is absolute so the client can read the source next. */
export interface RecallHit {
  title: string;
  permalink: string;
  /** Absolute file path in the store. */
  path: string;
  /** `#heading-slug` when the best match is a heading line, else `L<file line>`. */
  locator: string;
  /** tf-idf over query terms, plus the title-phrase boost when it applies. */
  score: number;
  /** Best matching line, collapsed — only with `with_context`. */
  snippet?: string;
}

/**
 * English stopwords dropped from the token stream. Keeping this list small is
 * deliberate: every word removed here is a word that can no longer be recalled.
 */
const STOPWORDS = new Set([
  "a", "about", "all", "also", "an", "and", "any", "are", "as", "at", "be",
  "because", "been", "being", "but", "by", "can", "could", "did", "do", "does",
  "down", "each", "every", "for", "from", "had", "has", "have", "he", "her",
  "here", "him", "his", "how", "i", "if", "in", "into", "is", "it", "its",
  "just", "may", "me", "might", "more", "most", "must", "my", "no", "not",
  "of", "on", "only", "or", "other", "our", "out", "over", "own", "per",
  "same", "shall", "she", "should", "so", "some", "such", "than", "that",
  "the", "their", "them", "then", "there", "these", "they", "this", "those",
  "to", "too", "under", "up", "us", "very", "via", "was", "we", "were",
  "what", "when", "where", "which", "while", "who", "why", "will", "with",
  "would", "you", "your",
]);

/**
 * Tokenize text for the index: ASCII-folded (diacritics stripped, matching
 * `slugifyPermalink`'s folding), lowercased, split on non-alphanumerics,
 * stopwords and single characters dropped. `[category]` observation brackets,
 * `[[wikilink]]` brackets, and Markdown punctuation all degrade to word
 * boundaries, so a relation target and a prose mention tokenize identically.
 */
export function tokenize(text: string): string[] {
  const folded = asciiFold(text);
  const tokens: string[] = [];
  for (const raw of folded.match(/[a-z0-9]+/g) ?? []) {
    if (raw.length < 2 || STOPWORDS.has(raw)) {
      continue;
    }
    tokens.push(raw);
  }
  return tokens;
}

/** Strip diacritics and lowercase — shared by tokenize and the phrase fold. */
function asciiFold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Fold text to a comparable phrase form: ASCII-folded, every run of
 * non-alphanumerics collapsed to one space, trimmed. Hyphens and spaces are
 * both word separators, so a query for "tf-idf" matches a title containing
 * "tf-idf" and a title containing "tf idf" alike.
 */
export function foldText(text: string): string {
  return asciiFold(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Distinct tokens in first-appearance order — the scoring loop's term list. */
function distinctTokens(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokenize(text)) {
    if (!seen.has(token)) {
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

const HEADING = /^\s*#{1,6}\s/;
const FENCE = /^\s*```/;
const SNIPPET_MAX = 200;
const TITLE_PHRASE_BOOST = 1;
/** Score gap below which two hits count as tied (recency then path decide). */
const SCORE_EPSILON = 1e-9;

/**
 * Frontmatter keys consulted for recency, in priority order. Values are
 * parsed leniently (ISO strings, YAML dates, epoch numbers); unparseable
 * values fall through to the file mtime.
 */
const RECENCY_KEYS = ["modified", "created", "date"] as const;

function valueToMs(value: unknown): number | undefined {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? undefined : ms;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? undefined : ms;
  }
  return undefined;
}

function recencyMsFromFrontmatter(
  extraFrontmatter: Record<string, unknown> | undefined,
): number | undefined {
  for (const key of RECENCY_KEYS) {
    const ms = valueToMs(extraFrontmatter?.[key]);
    if (ms !== undefined) {
      return ms;
    }
  }
  return undefined;
}

/**
 * Split raw note text into body lines with their 1-based file line numbers.
 * Line-wise fence detection is stricter than parseNote's `indexOf` scan (an
 * exact `---` line, not any line starting with it) and only steers locators —
 * grammar validity stays parseNote's call.
 */
function splitBodyLines(content: string): {
  bodyLines: string[];
  bodyStartLine: number;
} {
  const text = content.startsWith("﻿") ? content.slice(1) : content;
  const allLines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  if (allLines[0] === "---") {
    const close = allLines.findIndex((line, i) => i > 0 && line === "---");
    if (close !== -1) {
      return {
        bodyLines: allLines.slice(close + 1),
        bodyStartLine: close + 2,
      };
    }
  }
  return { bodyLines: allLines, bodyStartLine: 1 };
}

/**
 * Build one index document from note text. Sync and pure in its inputs, so
 * tests can construct docs without a filesystem. Throws NoteParseError on
 * malformed YAML — the scanner skips such notes and reports them, keeping
 * recall alive for the rest of the store.
 */
export function buildDoc(
  relPath: string,
  absolutePath: string,
  content: string,
  mtimeMs: number,
): IndexedDoc {
  const parsed = parseNote(content);
  const { bodyLines, bodyStartLine } = splitBodyLines(content);

  const stem = relPath.replace(/\.md$/i, "").split(/[\\/]/).pop() ?? relPath;
  const title = parsed.frontmatter.title || stem;
  const permalink = parsed.frontmatter.permalink || slugifyPermalink(title);

  const tokenCounts = new Map<string, number>();
  let totalTokens = 0;
  const countToken = (token: string): void => {
    tokenCounts.set(token, (tokenCounts.get(token) ?? 0) + 1);
    totalTokens += 1;
  };
  for (const token of tokenize(title)) {
    countToken(token);
  }
  for (const line of bodyLines) {
    for (const token of tokenize(line)) {
      countToken(token);
    }
  }

  return {
    relPath,
    absolutePath,
    title,
    permalink,
    tokenCounts,
    totalTokens,
    titleFolded: foldText(title),
    bodyLines,
    bodyStartLine,
    recencyMs:
      recencyMsFromFrontmatter(parsed.extraFrontmatter) ?? mtimeMs,
  };
}

/**
 * tf-idf for one document against distinct query terms: tf is the term's
 * share of the document's tokens, idf is ln(1 + N/df) (smoothed, always
 * positive). The sum runs over query terms in first-appearance order, so a
 * given store state and query always produce bit-identical scores.
 */
function scoreDoc(
  doc: IndexedDoc,
  terms: string[],
  phrase: string,
  df: Map<string, number>,
  docTotal: number,
): number {
  let score = 0;
  if (doc.totalTokens > 0) {
    for (const term of terms) {
      const count = doc.tokenCounts.get(term);
      const docFreq = df.get(term);
      if (count === undefined || docFreq === undefined || docFreq === 0) {
        continue;
      }
      score += (count / doc.totalTokens) * Math.log(1 + docTotal / docFreq);
    }
  }
  // Exact title-phrase boost. The guard matters: `includes("")` is always
  // true, and an all-punctuation query would otherwise boost every note.
  if (phrase.length > 0 && doc.titleFolded.includes(phrase)) {
    score += TITLE_PHRASE_BOOST;
  }
  return score;
}

/** Best body line for a hit: most distinct query terms, earliest line wins ties. */
function findBestLine(
  doc: IndexedDoc,
  terms: string[],
): { fileLine: number; headingSlug: string | null; text: string } | null {
  let best:
    | { hits: number; fileLine: number; headingSlug: string | null; text: string }
    | null = null;
  let inFence = false;
  for (let i = 0; i < doc.bodyLines.length; i++) {
    const line = doc.bodyLines[i] ?? "";
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    const lineTokens = new Set(tokenize(line));
    let hits = 0;
    for (const term of terms) {
      if (lineTokens.has(term)) {
        hits += 1;
      }
    }
    if (hits > (best?.hits ?? 0)) {
      const isHeading = !inFence && HEADING.test(line);
      best = {
        hits,
        fileLine: doc.bodyStartLine + i,
        headingSlug: isHeading
          ? slugifyPermalink(line.replace(HEADING, "").trim())
          : null,
        text: line,
      };
    }
  }
  if (best === null) {
    return null;
  }
  return {
    fileLine: best.fileLine,
    headingSlug: best.headingSlug,
    text: best.text,
  };
}

/** Collapse whitespace and truncate a snippet line to SNIPPET_MAX. */
function toSnippet(text: string): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  return collapsed.length > SNIPPET_MAX
    ? `${collapsed.slice(0, SNIPPET_MAX)}…`
    : collapsed;
}

/**
 * Rank documents against a query. Pure: no corpus state beyond `docs`, no
 * clock — recency comes from each doc's recorded `recencyMs`. Ordering is
 * deterministic for a given store state: score desc (ties within
 * SCORE_EPSILON), then recency desc, then relPath asc.
 */
export function rankNotes(
  docs: readonly IndexedDoc[],
  query: string,
  limit: number,
  withContext: boolean,
): RecallHit[] {
  const terms = distinctTokens(query);
  const phrase = foldText(query);
  const docTotal = docs.length;

  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of doc.tokenCounts.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const scored = docs
    .map((doc) => ({ doc, score: scoreDoc(doc, terms, phrase, df, docTotal) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => {
      const byScore = b.score - a.score;
      if (Math.abs(byScore) > SCORE_EPSILON) {
        return byScore > 0 ? 1 : -1;
      }
      const byRecency = b.doc.recencyMs - a.doc.recencyMs;
      if (byRecency !== 0) {
        return byRecency > 0 ? 1 : -1;
      }
      return a.doc.relPath < b.doc.relPath
        ? -1
        : a.doc.relPath > b.doc.relPath
          ? 1
          : 0;
    });

  return scored.slice(0, limit).map(({ doc, score }) => {
    const best = findBestLine(doc, terms);
    const hit: RecallHit = {
      title: doc.title,
      permalink: doc.permalink,
      path: doc.absolutePath,
      locator:
        best === null
          ? "L1"
          : best.headingSlug !== null
            ? `#${best.headingSlug}`
            : `L${best.fileLine}`,
      score,
    };
    if (withContext && best !== null) {
      hit.snippet = toSnippet(best.text);
    }
    return hit;
  });
}

function logIndexError(error: unknown): void {
  console.error(`brainbag-mcp: recall index refresh failed: ${String(error)}`);
}

/**
 * The index the recall tool serves from: built by a startup scan, refreshed
 * by watcher-driven rescans that are serialized (no concurrent scans), never
 * reject, and keep the last good snapshot on failure — a note that fails to
 * parse or a transient IO error downgrades recall to stale, never to a crash.
 */
export class RecallIndex {
  private docs: IndexedDoc[] = [];
  private chain: Promise<void> = Promise.resolve();

  private constructor(
    private readonly storeDir: string,
    private readonly onError: (error: unknown) => void,
  ) {}

  /** Scan `storeDir` once. A scan failure at boot throws — fail fast, like config. */
  static async build(
    storeDir: string,
    onError: (error: unknown) => void = logIndexError,
  ): Promise<RecallIndex> {
    const index = new RecallIndex(storeDir, onError);
    await index.scanNow();
    return index;
  }

  /** Watcher-facing refresh: serialized, non-throwing, errors reported to onError. */
  rescan(): Promise<void> {
    const next = this.chain
      .then(() => this.scanNow())
      .catch((error: unknown) => {
        this.onError(error);
      });
    this.chain = next;
    return next;
  }

  /** Number of indexed notes — 0 means an empty store. */
  get size(): number {
    return this.docs.length;
  }

  /** The store this index serves (for guidance messages). */
  get storePath(): string {
    return this.storeDir;
  }

  /** Synchronous search against the current snapshot — one index state per call. */
  search(query: string, limit: number, withContext = false): RecallHit[] {
    return rankNotes(this.docs, query, limit, withContext);
  }

  private async scanNow(): Promise<void> {
    const relPaths = await listNotes(this.storeDir);
    const docs: IndexedDoc[] = [];
    for (const relPath of relPaths) {
      try {
        const absolutePath = path.resolve(this.storeDir, relPath);
        const [content, stats] = await Promise.all([
          readFile(absolutePath, "utf8"),
          stat(absolutePath),
        ]);
        docs.push(buildDoc(relPath, absolutePath, content, stats.mtimeMs));
      } catch (error) {
        // One unreadable or malformed note must not take recall down: skip
        // it and surface the reason on stderr — never silently.
        this.onError(error);
      }
    }
    // Single atomic swap: search reads one consistent snapshot.
    this.docs = docs;
  }
}
