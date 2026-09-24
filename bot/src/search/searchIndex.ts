import { watch, type FSWatcher, type ChokidarOptions } from 'chokidar';
import MiniSearch, { type SearchResult } from 'minisearch';
import type { Note, SearchHit } from '../types/vault.js';
import { NoteNotFoundError, type NoteStore } from '../store/noteStore.js';
import { makeSnippet } from './snippet.js';

/**
 * In-memory keyword index (minisearch) over the store, kept fresh by a
 * chokidar watcher — spec trade-off callout: keyword recall in v1, no
 * semantic search, no LLM in the loop. The initial index build rides the
 * watcher's own startup scan (it emits `add` for every existing .md file
 * before `ready`), so there is one indexing path instead of two that can
 * drift.
 */

export interface ScoredHit extends SearchHit {
  /** minisearch relevance score, higher is better. */
  score: number;
}

export interface SearchIndexOptions {
  /** Override watcher options in tests (e.g. short polling intervals). */
  watchOptions?: ChokidarOptions;
  /** Cap on hits returned per query. */
  limit?: number;
}

/** Per-call overrides for {@link SearchIndex.search}.
 *
 * `filter` restricts hits by note path BEFORE the cap is applied — folder
 * scoping filters during the scan, so hits from other folders can't crowd
 * a scoped query's top results out.
 */
export interface SearchCallOptions {
  filter?: (notePath: string) => boolean;
  limit?: number;
}

export class SearchIndex {
  private readonly mini = new MiniSearch({
    fields: ['title', 'body', 'tagsText'],
    storeFields: ['path', 'title', 'body'],
  });
  private readonly store: NoteStore;
  private readonly watchOptions: ChokidarOptions | undefined;
  private readonly limit: number;
  private watcher: FSWatcher | null = null;
  private ready: Promise<void> | null = null;

  private constructor(
    store: NoteStore,
    options: { watchOptions?: ChokidarOptions; limit?: number } = {},
  ) {
    this.store = store;
    this.watchOptions = options.watchOptions;
    this.limit = options.limit ?? 20;
  }

  /**
   * Create the index and start watching the store. Resolves once the initial
   * scan has indexed every existing note — callers may treat `create` as
   * "indexed at boot".
   */
  static async create(
    store: NoteStore,
    options: SearchIndexOptions = {},
  ): Promise<SearchIndex> {
    const index = new SearchIndex(store, options);
    const watcher = watch(store.root, {
      ignoreInitial: false,
      persistent: true,
      ...options.watchOptions,
    });
    index.watcher = watcher;
    // The initial scan emits `add` for every existing note before `ready`.
    // Those handlers are async (each reads + parses a file), so `ready` must
    // also wait for the in-flight batch to drain before callers may search.
    const inflight = new Set<Promise<void>>();
    const track = (promise: Promise<void>): void => {
      inflight.add(promise);
      void promise.finally(() => {
        inflight.delete(promise);
      });
    };
    index.ready = new Promise<void>((resolve, reject) => {
      watcher.once('ready', () => {
        const drain = (): void => {
          if (inflight.size === 0) {
            resolve();
          } else {
            setTimeout(drain, 10);
          }
        };
        drain();
      });
      watcher.once('error', (error: unknown) => reject(error));
    });
    watcher.on('add', (filePath: string) =>
      track(index.upsertFromFile(filePath)),
    );
    watcher.on('change', (filePath: string) =>
      track(index.upsertFromFile(filePath)),
    );
    watcher.on('unlink', (filePath: string) => index.remove(filePath));
    await index.ready;
    return index;
  }

  /**
   * Search the store; hits carry path, title, snippet, and relevance score.
   * An optional per-call filter scopes the query (the command core scopes
   * /recall to the channel's folder this way).
   */
  async search(
    query: string,
    options: SearchCallOptions = {},
  ): Promise<ScoredHit[]> {
    const trimmed = query.trim();
    if (trimmed === '') return [];
    const limit = options.limit ?? this.limit;
    const filter = options.filter;
    const results: SearchResult[] = this.mini.search(trimmed, {
      prefix: true,
      fuzzy: 0.2,
    });
    const hits: ScoredHit[] = [];
    for (const result of results) {
      if (hits.length >= limit) break;
      const resultPath = result['path'];
      if (
        filter !== undefined &&
        (typeof resultPath !== 'string' || !filter(resultPath))
      ) {
        continue;
      }
      const note = await this.readIndexedNote(result);
      if (note === null) continue;
      hits.push({
        path: note.path,
        title: note.title,
        snippet: makeSnippet(note.body, trimmed),
        score: result.score,
      });
    }
    return hits;
  }

  /**
   * Index one note right now, ahead of the watcher. The command core calls
   * this after a /remember write so an immediate /recall sees the new note
   * without racing chokidar's notification latency; the watcher re-fires on
   * the same file afterwards and upserts idempotently.
   */
  async reindex(relativePath: string): Promise<void> {
    const note = await this.store.read(relativePath).catch((cause: unknown) => {
      if (cause instanceof NoteNotFoundError) return null;
      throw cause;
    });
    if (note === null) return;
    this.indexNote(note);
  }

  /** Stop the watcher; safe to call twice. */
  async close(): Promise<void> {
    if (this.watcher === null) return;
    const watcher = this.watcher;
    this.watcher = null;
    await watcher.close();
  }

  private async upsertFromFile(filePath: string): Promise<void> {
    if (!filePath.endsWith('.md')) return;
    const note = await this.store
      .read(relativeTo(this.store.root, filePath))
      .catch(() => null);
    if (note === null) return;
    this.indexNote(note);
  }

  private remove(filePath: string): void {
    if (!filePath.endsWith('.md')) return;
    const relativePath = relativeTo(this.store.root, filePath);
    if (this.mini.has(relativePath)) {
      this.mini.discard(relativePath);
    }
  }

  private indexNote(note: Note): void {
    const document = {
      id: note.path,
      path: note.path,
      title: note.title,
      body: note.body,
      tagsText: note.tags.join(' '),
    };
    if (this.mini.has(note.path)) {
      this.mini.discard(note.path);
    }
    this.mini.add(document);
  }

  /** Re-read a hit's note so the snippet reflects the file, not a stale index copy. */
  private async readIndexedNote(result: SearchResult): Promise<Note | null> {
    const pathValue = result['path'];
    if (typeof pathValue !== 'string') return null;
    return await this.store.read(pathValue).catch(() => null);
  }
}

function relativeTo(root: string, filePath: string): string {
  return filePath.startsWith(root + '/')
    ? filePath.slice(root.length + 1)
    : filePath;
}
