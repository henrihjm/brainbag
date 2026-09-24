import { promises as fs } from 'node:fs';
import path from 'node:path';
import { VaultError, type Note, type NoteDoc } from '../types/vault.js';
import {
  buildNoteFile,
  parseNoteFile,
  permalinkFor,
  type Attribution,
} from './frontmatter.js';
import { atomicWriteFile } from './atomicWrite.js';

/**
 * Plain-Markdown store boundary: reads and writes notes under the configured
 * store root as plain files, so basic-memory's own watcher indexes them like
 * any other Markdown. All paths are store-relative and resolved against the
 * root; anything resolving outside it (traversal or symlink) is refused with a
 * typed 4xx-class error before any I/O.
 */

/**Thrown when a note file does not exist. Maps to HTTP 404; still kind 'io' for client compat. */
export class NoteNotFoundError extends VaultError {
  constructor(message: string) {
    super('io', message);
    this.name = 'NoteNotFoundError';
  }
}

export interface WriteOptions {
  /** Explicit front matter title; defaults to the first H1, then the filename stem. */
  title?: string;
  /** Front matter type; basic-memory's default is "note". */
  type?: string;
  /** Attribution footer for bot-written notes; omit for unattributed writes. */
  attribution?: Attribution;
}

export class NoteStore {
  private readonly rootReal: string;

  private constructor(rootReal: string) {
    this.rootReal = rootReal;
  }

  /**
   * Boot gate: the store path must exist and be a readable directory, or the
   * binary refuses to start (spec failure table — no partial state, no silent
   * empty store).
   */
  static async create(storePath: string): Promise<NoteStore> {
    const root = path.resolve(storePath);
    let real: string;
    try {
      real = await fs.realpath(root);
    } catch {
      throw new VaultError(
        'io',
        `The knowledge store folder "${storePath}" does not exist or is not readable. ` +
          `Create it (or fix store_path in the config) and start the bot again.`,
      );
    }
    const stat = await fs.stat(real).catch(() => null);
    if (stat === null || !stat.isDirectory()) {
      throw new VaultError(
        'io',
        `The knowledge store path "${storePath}" is not a folder.`,
      );
    }
    return new NoteStore(real);
  }

  /** The resolved, real path of the store root (for /api/vault/status). */
  get root(): string {
    return this.rootReal;
  }

  async write(
    relativePath: string,
    doc: NoteDoc,
    options: WriteOptions = {},
  ): Promise<Note> {
    const target = await this.safeAbsoluteWithRealpath(relativePath);
    if (!target.endsWith('.md')) {
      throw new VaultError(
        'invalid_input',
        `Notes must be Markdown files (".md"), got "${relativePath}".`,
      );
    }
    const title =
      options.title?.trim() ||
      firstHeading(doc.body) ||
      path.basename(target, '.md');
    const fields = {
      title,
      type: options.type ?? 'note',
      tags: doc.tags,
      permalink: permalinkFor(title),
    };
    await fs.mkdir(path.dirname(target), { recursive: true });
    await atomicWriteFile(
      target,
      buildNoteFile(fields, doc.body, options.attribution),
    );
    return await this.read(relativePath);
  }

  async read(relativePath: string): Promise<Note> {
    const target = await this.safeAbsoluteWithRealpath(relativePath);
    const [raw, stat] = await Promise.all([
      fs.readFile(target, 'utf8').catch((cause: unknown) => {
        throw this.toNoteError(relativePath, cause);
      }),
      fs.stat(target).catch((cause: unknown) => {
        throw this.toNoteError(relativePath, cause);
      }),
    ]);
    return parseNoteFile(
      raw,
      target,
      path.relative(this.rootReal, target),
      Math.floor(stat.mtimeMs / 1000),
    );
  }

  /** All notes in the store, most recently modified first. */
  async list(): Promise<Note[]> {
    const files = await this.collectMarkdownFiles(this.rootReal);
    const notes = await Promise.all(
      files.map((file) => this.read(path.relative(this.rootReal, file))),
    );
    return notes.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async delete(relativePath: string): Promise<void> {
    const target = await this.safeAbsoluteWithRealpath(relativePath);
    await fs.unlink(target).catch((cause: unknown) => {
      throw this.toNoteError(relativePath, cause);
    });
  }

  /**
   * Resolve a store-relative path and refuse anything that lexically escapes
   * the store root (traversal attempts get a typed 4xx, never a write).
   */
  private async safeAbsolute(relativePath: string): Promise<string> {
    if (relativePath === null || relativePath.trim() === '') {
      throw new VaultError('invalid_input', 'Missing "path" parameter.');
    }
    const absolute = path.resolve(this.rootReal, relativePath);
    if (
      absolute !== this.rootReal &&
      !absolute.startsWith(this.rootReal + path.sep)
    ) {
      throw new VaultError(
        'invalid_input',
        `Path escapes the store: ${relativePath}`,
      );
    }
    return absolute;
  }

  /**
   * Like safeAbsolute, but also refuses paths whose deepest existing ancestor
   * symlinks outside the store — the honest reading of "any path resolving
   * outside the store root".
   */
  private async safeAbsoluteWithRealpath(
    relativePath: string,
  ): Promise<string> {
    const absolute = await this.safeAbsolute(relativePath);
    const deepestExisting = await this.deepestExistingAncestor(absolute);
    try {
      const real = await fs.realpath(deepestExisting);
      if (
        real !== this.rootReal &&
        !real.startsWith(this.rootReal + path.sep)
      ) {
        throw new VaultError(
          'invalid_input',
          `Path escapes the store: ${relativePath}`,
        );
      }
    } catch (cause) {
      if (cause instanceof VaultError) throw cause;
      throw this.toNoteError(relativePath, cause);
    }
    return absolute;
  }

  private async deepestExistingAncestor(absolute: string): Promise<string> {
    let current = absolute;
    for (let depth = 0; depth < 64; depth++) {
      try {
        await fs.stat(current);
        return current;
      } catch {
        const parent = path.dirname(current);
        if (parent === current) return current;
        current = parent;
      }
    }
    return current;
  }

  private toNoteError(relativePath: string, cause: unknown): VaultError {
    if (cause instanceof VaultError) return cause;
    if (isMissingFileError(cause)) {
      return new NoteNotFoundError(`Note not found: ${relativePath}`);
    }
    const message = cause instanceof Error ? cause.message : String(cause);
    return new VaultError(
      'io',
      `Could not access note "${relativePath}": ${message}`,
    );
  }

  private async collectMarkdownFiles(directory: string): Promise<string[]> {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        files.push(...(await this.collectMarkdownFiles(absolute)));
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(absolute);
      }
    }
    return files;
  }
}

function firstHeading(body: string): string | null {
  const heading = /^#\s+(.+?)\s*$/m.exec(body);
  return heading?.[1] ?? null;
}

function isMissingFileError(cause: unknown): boolean {
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    (cause as { code?: string }).code === 'ENOENT'
  );
}
