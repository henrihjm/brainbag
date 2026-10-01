// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  NoteParseError,
  parseNote,
  renderNote,
  type NoteLike,
} from "./grammar.js";

/**
 * File IO against the shared store (BRAINBAG_STORE). Everything in the store
 * is an upstream-grammar Markdown note; writes are atomic (temp file + rename)
 * so a crash mid-write never leaves a half-written note for the upstream
 * file-watcher or our own reader to ingest.
 */

/** Thrown when a store operation is refused (unsafe path, IO failure). */
export class StoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreError";
  }
}

const NOTE_SUFFIX = ".md";

function isNotePath(relPath: string): boolean {
  return relPath.toLowerCase().endsWith(NOTE_SUFFIX);
}

/**
 * Resolve a store-relative note path to an absolute path, refusing anything
 * that is not a plain `.md` note inside the store: absolute paths, `..`
 * escapes, and hidden segments (dot-directories are tool cruft — Obsidian
 * configs, editor droppings — never notes).
 *
 * The returned path is fully resolved against `storeDir`; callers can use it
 * for IO without further validation.
 */
export function resolveStorePath(storeDir: string, relPath: string): string {
  if (relPath.length === 0) {
    throw new StoreError("note path must not be empty");
  }
  if (path.isAbsolute(relPath)) {
    throw new StoreError(
      `note path must be relative to the store, got ${JSON.stringify(relPath)}`,
    );
  }
  if (!isNotePath(relPath)) {
    throw new StoreError(
      `note path must end in ${NOTE_SUFFIX}, got ${JSON.stringify(relPath)}`,
    );
  }
  const segments = relPath.split(/[\\/]/);
  if (segments.some((segment) => segment.startsWith("."))) {
    throw new StoreError(
      `note path must not contain hidden segments, got ${JSON.stringify(relPath)}`,
    );
  }
  const storeRoot = path.resolve(storeDir);
  const resolved = path.resolve(storeRoot, relPath);
  if (
    resolved === storeRoot ||
    !resolved.startsWith(storeRoot + path.sep)
  ) {
    throw new StoreError(
      `note path escapes the store: ${JSON.stringify(relPath)}`,
    );
  }
  return resolved;
}

/**
 * Atomically write note text to a store-relative path and return the absolute
 * path written. The temp file is a hidden sibling (same directory → same
 * filesystem, so rename is atomic) and is removed on failure; hidden files
 * are invisible to the store reader and watcher by contract.
 */
export async function writeNoteText(
  storeDir: string,
  relPath: string,
  content: string,
): Promise<string> {
  const target = resolveStorePath(storeDir, relPath);
  const temp = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomUUID()}.tmp`,
  );
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(temp, content, "utf8");
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {
      // Best-effort cleanup; the original IO error is the one that matters.
    });
    throw new StoreError(
      `cannot write ${JSON.stringify(relPath)} in store ${storeDir}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return target;
}

/** Render a note to upstream grammar and write it atomically into the store. */
/** A note read back from the store, with the paths that locate it. */
export interface StoredNote {
  /** Path relative to the store root. */
  relPath: string;
  absolutePath: string;
  note: ReturnType<typeof parseNote>;
}

/**
 * Read and parse a store-relative note. Returns `null` when the note does
 * not exist (callers decide what "missing" means for their workflow); any
 * other IO failure or a grammar violation throws with the path in context.
 */
export async function readNote(
  storeDir: string,
  relPath: string,
): Promise<StoredNote | null> {
  const absolutePath = resolveStorePath(storeDir, relPath);
  let content: string;
  try {
    content = await readFile(absolutePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw new StoreError(
      `cannot read ${JSON.stringify(relPath)} in store ${storeDir}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  try {
    return { relPath, absolutePath, note: parseNote(content) };
  } catch (error) {
    if (error instanceof NoteParseError) {
      throw new NoteParseError(`${JSON.stringify(relPath)}: ${error.message}`);
    }
    throw error;
  }
}

/**
 * List every note in the store as a store-relative path (sorted, recursive).
 * Hidden segments and non-`.md` files are skipped: the store contract is
 * "everything visible is an upstream-grammar Markdown note", and hidden
 * names are tool droppings (`.obsidian`, brainbag's own temp writes) —
 * never notes.
 */
export async function listNotes(storeDir: string): Promise<string[]> {
  const storeRoot = path.resolve(storeDir);
  const notes: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      throw new StoreError(
        `cannot read store directory ${dir}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue;
      }
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
        notes.push(path.relative(storeRoot, absolute));
      }
    }
  }

  await walk(storeRoot);
  return notes.sort();
}

/** Render a note to upstream grammar and write it atomically into the store. */
export async function writeNote(
  storeDir: string,
  relPath: string,
  note: NoteLike,
): Promise<string> {
  return writeNoteText(storeDir, relPath, renderNote(note));
}
