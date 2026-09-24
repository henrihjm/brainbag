// Store note parsing — pure front-matter and Markdown helpers shared by the
// store checks, plus the loader that reads the store through the Environment
// port (spec: "Ports and pure checks" — no check module touches fs directly).
//
// YAML support is a deliberate subset: flat top-level `key: value` fields
// (bare or quoted), with nested/list continuation lines folded away. That
// covers every field the checks read — title, type, tags, permalink,
// created, modified, per the documented knowledge format (spec A3: the
// schema mirrors the docs, not the pip package's internals, which stay
// unverified offline). A note this parser cannot read surfaces as a
// missing-block finding, never as a silent pass.

import type { Environment } from "../types.ts";
import { STORE_DISPLAY_ROOT, storeRoot } from "./paths.ts";

/** Documented front-matter fields; anything else is a store.schema info finding. */
export const KNOWN_FRONT_MATTER_FIELDS: readonly string[] = [
  "title",
  "type",
  "tags",
  "permalink",
  "created",
  "modified",
];

export interface FrontMatter {
  /** 1-based line of the opening `---`. */
  startLine: number;
  /** 1-based line of the closing `---`. */
  endLine: number;
  /** Top-level field values, quote-stripped, in file order (Map preserves it). */
  fields: Map<string, string>;
  /** 1-based line of each top-level field's key — line evidence for schema findings. */
  fieldLines: Map<string, number>;
}

export interface StoreNote {
  /** Path relative to the store root, forward-slashed, e.g. "projects/gamma.md". */
  relPath: string;
  /** Display form for evidence — always `~/basic-memory/<relPath>` (spec JSON example). */
  displayPath: string;
  /** Absolute path on the audited machine — FixPlan.fileEdit targets only. */
  absPath: string;
  /** Filename without the .md extension — the default title (docs: title defaults to filename stem). */
  stem: string;
  lines: string[];
  frontMatter: FrontMatter | null;
}

/** A note the loader listed but could not read (permissions, vanished mid-run). */
export interface UnreadableNote {
  displayPath: string;
  absPath: string;
}

export interface LoadedStore {
  notes: StoreNote[];
  unreadable: UnreadableNote[];
}

/**
 * The kebab-case form used for permalinks (docs: "kebab-case from title").
 * Letters and digits survive; every other run collapses to one hyphen.
 */
export function kebabCase(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Parse the leading front-matter block; null when absent or unterminated. */
export function parseFrontMatter(lines: string[]): FrontMatter | null {
  const first = (lines[0] ?? "").replace(/^\uFEFF/, "").trimEnd();
  if (first !== "---") return null;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i]?.trimEnd() !== "---") continue;
    return parseFields(lines.slice(1, i), i + 1);
  }
  // An unterminated `---` is not a front-matter block — the file renders as
  // a horizontal rule followed by body text, so that is what we report.
  return null;
}

/** Parse block interior lines (line numbers are 1-based, `startAt` = closing-dash line). */
function parseFields(interior: string[], startAt: number): FrontMatter {
  const fields = new Map<string, string>();
  const fieldLines = new Map<string, number>();
  interior.forEach((raw, offset) => {
    const lineNo = startAt + offset;
    // Continuation lines (nested maps, list items) belong to the field above
    // them — none of the fields the checks read span lines, so they are folded.
    if (/^[ \t]/.test(raw)) return;
    const match = /^([A-Za-z][A-Za-z0-9_-]*):(?:\s+(.*))?$/.exec(raw);
    if (match === null) return; // comments and stray text carry no field
    fields.set(match[1] as string, cleanValue(match[2] ?? ""));
    fieldLines.set(match[1] as string, lineNo);
  });
  return { startLine: 1, endLine: startAt, fields, fieldLines };
}

/** Trim, then strip one layer of symmetric surrounding quotes. */
function cleanValue(value: string): string {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.endsWith(quote) && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/** Assemble a note from raw content. `root` must be the store's absolute path. */
export function parseNote(root: string, absPath: string, content: string): StoreNote {
  const prefix = `${root.replace(/\/+$/, "")}/`;
  const relPath = absPath.startsWith(prefix) ? absPath.slice(prefix.length) : absPath;
  const base = relPath.split("/").pop() ?? relPath;
  return {
    relPath,
    displayPath: `${STORE_DISPLAY_ROOT}/${relPath}`,
    absPath,
    stem: base.endsWith(".md") ? base.slice(0, -3) : base,
    lines: content.split("\n"),
    frontMatter: parseFrontMatter(content.split("\n")),
  };
}

/**
 * Canonical front-matter block for a new/stub note (spec: front-matter fix —
 * "title from filename stem, kebab permalink"). Ends with a trailing blank
 * line so prepending ahead of existing bytes leaves valid Markdown.
 */
export function canonicalFrontMatterBlock(title: string): string {
  const permalink = kebabCase(title);
  const lines = ["---", `title: ${title}`, "type: note"];
  // A stem with no kebab form (e.g. non-ASCII only) cannot declare a usable
  // permalink — basic-memory derives one at sync time instead.
  if (permalink.length > 0) lines.push(`permalink: ${permalink}`);
  return `${lines.join("\n")}\n---\n\n`;
}

/**
 * Load every Markdown note in the store through the Environment port.
 * Obsidian-style dot-directories (.obsidian, .trash) are not notes and are
 * skipped — flagging their internals would be a false positive.
 */
export async function loadStoreNotes(env: Environment): Promise<LoadedStore> {
  const root = storeRoot(env);
  const files = await env.listFiles(root, "*.md");
  const notes: StoreNote[] = [];
  const unreadable: UnreadableNote[] = [];
  for (const absPath of files) {
    const content = await env.readFile(absPath);
    if (content === null) {
      unreadable.push({ absPath, displayPath: `${STORE_DISPLAY_ROOT}/${displayRel(root, absPath)}` });
      continue;
    }
    const note = parseNote(root, absPath, content);
    if (note.relPath.split("/").some((segment) => segment.startsWith("."))) continue;
    notes.push(note);
  }
  return { notes, unreadable };
}

/** Best-effort relative path for display; falls back to the raw path. */
function displayRel(root: string, absPath: string): string {
  const prefix = `${root.replace(/\/+$/, "")}/`;
  return absPath.startsWith(prefix) ? absPath.slice(prefix.length) : absPath;
}
