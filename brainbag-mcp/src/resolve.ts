import path from "node:path";
import { NoteParseError, type NoteLike } from "./grammar.js";
import { listNotes, readNote, type StoredNote } from "./store.js";

/**
 * Resolve a caller's note reference — a title, a permalink, or a path — to a
 * note in the store. Shared by the workflow tools (forget, link, and later
 * timeline/brief) so every tool accepts references the same way: whatever
 * recall cites (an absolute store path) and whatever a human would type
 * (title or permalink) both work.
 */

/** Thrown when a reference matches nothing, several notes, or an unsafe path. */
export class NoteRefResolutionError extends Error {
  /** Store-relative paths of the competing notes, when the ref was ambiguous. */
  readonly candidates: string[];

  constructor(message: string, candidates: string[] = []) {
    super(message);
    this.name = "NoteRefResolutionError";
    this.candidates = candidates;
  }
}

/** How a reference was matched, for results that report what happened. */
export type NoteRefKind = "path" | "permalink" | "title";

export interface ResolvedNoteRef {
  kind: NoteRefKind;
  /** Path relative to the store root. */
  relPath: string;
  absolutePath: string;
  /** The parsed note. */
  note: NoteLike;
}

function looksLikePath(ref: string): boolean {
  return (
    ref.toLowerCase().endsWith(".md") || ref.includes("/") || ref.includes("\\")
  );
}

/**
 * Resolve a store path — absolute (as recall cites it) or store-relative —
 * and read the note. An absolute path outside the store falls through to
 * resolveStorePath, whose error already names the escape precisely.
 */
async function resolveByPath(
  storeDir: string,
  ref: string,
): Promise<ResolvedNoteRef> {
  let relPath = ref;
  if (path.isAbsolute(ref)) {
    const storeRoot = path.resolve(storeDir);
    const resolved = path.resolve(ref);
    if (resolved.startsWith(storeRoot + path.sep)) {
      relPath = path.relative(storeRoot, resolved);
    }
  }
  const note = await readNote(storeDir, relPath);
  if (note === null) {
    throw new NoteRefResolutionError(
      `no note at path ${JSON.stringify(ref)} in the store`,
    );
  }
  return {
    kind: "path",
    relPath: note.relPath,
    absolutePath: note.absolutePath,
    note: note.note,
  };
}

/**
 * Resolve a note reference. Precedence: path → exact permalink → exact title
 * → unique case-insensitive match. Titles are not guaranteed unique, so a
 * multi-note match is an error listing the candidates rather than a guess.
 */
export async function resolveNoteRef(
  storeDir: string,
  ref: string,
): Promise<ResolvedNoteRef> {
  const trimmed = ref.trim();
  if (trimmed.length === 0) {
    throw new NoteRefResolutionError("note reference must not be empty");
  }
  if (looksLikePath(trimmed)) {
    return resolveByPath(storeDir, trimmed);
  }

  interface Match {
    kind: Exclude<NoteRefKind, "path">;
    stored: StoredNote;
  }
  const exact: Match[] = [];
  const loose: Match[] = [];
  const lower = trimmed.toLowerCase();

  for (const relPath of await listNotes(storeDir)) {
    let stored: StoredNote | null;
    try {
      stored = await readNote(storeDir, relPath);
    } catch (error) {
      if (error instanceof NoteParseError) {
        // A malformed sibling note must not block resolving well-formed
        // ones; it stays reachable by path.
        continue;
      }
      throw error;
    }
    if (stored === null) {
      continue;
    }
    const { title, permalink } = stored.note.frontmatter;
    if (permalink === trimmed) {
      exact.push({ kind: "permalink", stored });
    } else if (title === trimmed) {
      exact.push({ kind: "title", stored });
    } else if (
      permalink.toLowerCase() === lower ||
      title.toLowerCase() === lower
    ) {
      loose.push({ kind: "title", stored });
    }
  }

  const matched = exact.length > 0 ? exact : loose;
  if (matched.length === 1) {
    const match = matched[0];
    if (match !== undefined) {
      return {
        kind: match.kind,
        relPath: match.stored.relPath,
        absolutePath: match.stored.absolutePath,
        note: match.stored.note,
      };
    }
  }
  if (matched.length > 1) {
    const paths = matched.map((match) => match.stored.relPath);
    throw new NoteRefResolutionError(
      `${JSON.stringify(trimmed)} matches ${matched.length} notes — pass the store path of the one you mean`,
      paths,
    );
  }
  throw new NoteRefResolutionError(
    `no note matches ${JSON.stringify(trimmed)} — pass the note's title, permalink, or store path`,
  );
}
