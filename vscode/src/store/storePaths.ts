import { access, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import * as path from 'node:path';

/** The manifest default for `brainbag.storePath` (spec: the store lives outside the repo). */
export const DEFAULT_STORE_PATH = '~/basic-memory';

export type StorePathIssue = 'NOT_ABSOLUTE' | 'MISSING' | 'NOT_READABLE';

/** Typed failure for every store-path condition a surface must render calmly. */
export class StorePathError extends Error {
  readonly kind: StorePathIssue;

  constructor(kind: StorePathIssue, message: string) {
    super(message);
    this.name = 'StorePathError';
    this.kind = kind;
  }
}

/** One `.md` file in the store, as the tree needs it. */
export interface NoteFileInfo {
  absolutePath: string;
  /** Store-relative path with posix separators, e.g. "engineering/auth-rate-limiting.md". */
  storeRelativePath: string;
  /** Store-relative folder; '' for the store root. */
  folder: string;
  fileName: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface StoreCheck {
  resolvedPath: string;
  exists: boolean;
  readable: boolean;
}

export interface StorePathsOptions {
  /** Raw `brainbag.storePath` value; empty/undefined falls back to DEFAULT_STORE_PATH. */
  settingValue?: string;
  /** Home directory for tilde expansion; defaults to os.homedir(). */
  homeDir?: string;
}

// .md and .markdown are both indexed by basic-memory itself (edit_note's
// disk-recovery accepts exactly these suffixes).
const MARKDOWN_SUFFIXES = ['.md', '.markdown'];

/**
 * Resolves, checks, and indexes the basic-memory store on disk.
 *
 * AGENTS.md rule behind the absolute enforcement: the store lives outside the
 * repo at ~/basic-memory — "do not try to read repo-relative paths to find
 * it". A relative setting is a configuration error, never something to
 * silently resolve against a workspace.
 *
 * Deliberately free of any `vscode` import; callers pass the raw setting
 * value so the class unit-tests in plain node.
 */
export class StorePaths {
  private readonly rawValue: string;
  private readonly home: string;

  constructor(options: StorePathsOptions = {}) {
    const value = options.settingValue?.trim();
    this.rawValue = value ? value : DEFAULT_STORE_PATH;
    this.home = options.homeDir ?? homedir();
  }

  /**
   * The resolved absolute store path. Expands a leading `~`; throws
   * StorePathError('NOT_ABSOLUTE') for anything that would resolve against
   * the working directory (repo-relative paths are forbidden by AGENTS.md).
   */
  resolve(): string {
    const value = this.rawValue;
    let expanded: string;
    if (value === '~') {
      expanded = this.home;
    } else if (value.startsWith('~/') || value.startsWith('~\\')) {
      expanded = path.join(this.home, value.slice(2));
    } else if (value.startsWith('~')) {
      // `~user/...` cannot be resolved portably — refuse rather than guess.
      throw new StorePathError(
        'NOT_ABSOLUTE',
        `"${value}" is not a supported brainbag.storePath — use an absolute path or "~/<folder>".`,
      );
    } else if (path.isAbsolute(value)) {
      expanded = value;
    } else {
      throw new StorePathError(
        'NOT_ABSOLUTE',
        `"${value}" is not absolute — brainbag.storePath must be an absolute path (the store lives outside the repo, e.g. ~/basic-memory).`,
      );
    }
    return path.normalize(expanded);
  }

  /** Whether the resolved path exists and is a directory. */
  async exists(): Promise<boolean> {
    try {
      return (await stat(this.resolve())).isDirectory();
    } catch {
      return false;
    }
  }

  /** Whether the resolved path is readable by this process. */
  async isReadable(): Promise<boolean> {
    try {
      await access(this.resolve());
      return true;
    } catch {
      return false;
    }
  }

  /** Both checks in one resolve — the tree's calm-state probe. */
  async check(): Promise<StoreCheck> {
    let resolvedPath: string;
    try {
      resolvedPath = this.resolve();
    } catch (err) {
      // A non-absolute setting can still be probed: report it as not existing
      // so surfaces render the calm configuration state.
      if (err instanceof StorePathError) {
        return { resolvedPath: this.rawValue, exists: false, readable: false };
      }
      throw err;
    }
    const exists = await this.exists();
    const readable = exists ? await this.isReadable() : false;
    return { resolvedPath, exists, readable };
  }

  /**
   * Recursive index of every Markdown file in the store, sorted by
   * store-relative path for deterministic output. Dot-directories are
   * skipped (editor/VCS noise, not notes).
   *
   * @throws StorePathError('MISSING' | 'NOT_READABLE') so callers can render
   * the calm degraded state instead of a raw filesystem error.
   */
  async listNotes(): Promise<NoteFileInfo[]> {
    const root = this.resolve();
    if (!(await this.exists())) {
      throw new StorePathError('MISSING', `The store directory ${root} does not exist.`);
    }
    if (!(await this.isReadable())) {
      throw new StorePathError('NOT_READABLE', `The store directory ${root} is not readable.`);
    }
    const notes: NoteFileInfo[] = [];
    await this.walk(root, '', notes);
    return notes.sort((a, b) => (a.storeRelativePath < b.storeRelativePath ? -1 : 1));
  }

  /** The `limit` most recently modified notes — the tree's Recent section. */
  async recentNotes(limit: number): Promise<NoteFileInfo[]> {
    const notes = await this.listNotes();
    return notes
      .slice()
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, Math.max(0, limit));
  }

  private async walk(directory: string, storeRelativeDir: string, out: NoteFileInfo[]): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (err) {
      // A directory disappearing mid-walk is a race with the user's editor —
      // surface it as the readable-state problem it is, not a crash.
      throw new StorePathError('NOT_READABLE', `Could not read ${directory}: ${errorMessage(err)}`);
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue;
        const childDir = storeRelativeDir ? `${storeRelativeDir}/${entry.name}` : entry.name;
        await this.walk(path.join(directory, entry.name), childDir, out);
        continue;
      }
      if (!entry.isFile() || !MARKDOWN_SUFFIXES.some((suffix) => entry.name.toLowerCase().endsWith(suffix))) {
        continue;
      }
      const absolutePath = path.join(directory, entry.name);
      const info = await stat(absolutePath);
      out.push({
        absolutePath,
        storeRelativePath: storeRelativeDir ? `${storeRelativeDir}/${entry.name}` : entry.name,
        folder: storeRelativeDir,
        fileName: entry.name,
        mtimeMs: info.mtimeMs,
        sizeBytes: info.size,
      });
    }
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
