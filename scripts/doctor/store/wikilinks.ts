// Wikilink extraction and resolution — the store.links engine, pure and
// order-pinnable. Resolution follows the documented order (spec: permalink →
// title → file path → filename stem, case-insensitive, `_`/`-` equivalent);
// `resolveWikilink` returns WHICH note matched and AT WHICH STAGE so tests
// can pin the order in both directions, while the check itself only asks
// whether a link resolves at all.
//
// A link resolves when ANY note matches at the current stage. Ambiguity
// (two notes matching the same stage) is basic-memory's problem, and
// duplicate permalinks — its main cause — are store.schema's finding; the
// doctor does not add a second opinion on top.

import { kebabCase, type StoreNote } from "./notes.ts";

export interface WikiLinkOccurrence {
  /** Link target as written, after alias/heading stripping. */
  target: string;
  /** 1-based line the link appears on. */
  line: number;
}

export type ResolutionStage = "permalink" | "title" | "path" | "stem";

export interface NoteIdentity {
  note: StoreNote;
  /**
   * Effective permalink, normalized: the declared front-matter permalink, or
   * the docs' default (kebab-case of the title, falling back to the stem
   * when the note has no title). Empty when the title has no kebab form.
   */
  permalink: string;
  /** Declared title only — a stem fallback lives in the stem stage, not here. */
  title: string | null;
  /** Relative path without extension, normalized. */
  pathKey: string;
  /** Filename stem, normalized. */
  stem: string;
}

export interface LinkIndex {
  byPermalink: Map<string, NoteIdentity>;
  byTitle: Map<string, NoteIdentity>;
  byPath: Map<string, NoteIdentity>;
  byStem: Map<string, NoteIdentity>;
}

export interface LinkResolution {
  identity: NoteIdentity;
  stage: ResolutionStage;
}

/**
 * Canonical key form: case-insensitive with `_` and `-` equivalent (spec:
 * store.links row). Applied to link targets and every index key alike.
 */
export function normalizeLinkKey(text: string): string {
  return text.trim().toLowerCase().replaceAll("_", "-");
}

/** Strip a trailing .md so path/stem links written with the extension still resolve. */
function stripMd(text: string): string {
  return text.toLowerCase().endsWith(".md") ? text.slice(0, -3) : text;
}

/** Target as written minus its display alias and heading/block reference. */
function cleanTarget(raw: string): string {
  const withoutAlias = raw.split("|", 1)[0] ?? "";
  const withoutRef = withoutAlias.split("#", 1)[0] ?? "";
  return withoutRef.trim();
}

/**
 * Extract `[[wikilinks]]` with their line numbers, deduplicated per line and
 * target. Embeds (`![[...]]`) count as links too — they resolve the same way.
 */
export function extractWikilinks(lines: string[]): WikiLinkOccurrence[] {
  const out: WikiLinkOccurrence[] = [];
  const seen = new Set<string>();
  lines.forEach((text, offset) => {
    for (const match of text.matchAll(/\[\[([^\[\]]+)\]\]/g)) {
      const target = cleanTarget(match[1] ?? "");
      if (target === "") continue; // `[[]]` or a bare heading ref has no target
      const key = `${offset + 1}\u0000${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ target, line: offset + 1 });
    }
  });
  return out;
}

/** One index entry per note; first wins per key — duplicates are store.schema's finding. */
export function buildLinkIndex(notes: StoreNote[]): LinkIndex {
  const byPermalink = new Map<string, NoteIdentity>();
  const byTitle = new Map<string, NoteIdentity>();
  const byPath = new Map<string, NoteIdentity>();
  const byStem = new Map<string, NoteIdentity>();
  for (const note of notes) {
    const identity = buildIdentity(note);
    if (identity.permalink !== "" && !byPermalink.has(identity.permalink)) {
      byPermalink.set(identity.permalink, identity);
    }
    if (identity.title !== null && !byTitle.has(normalizeLinkKey(identity.title))) {
      byTitle.set(normalizeLinkKey(identity.title), identity);
    }
    if (!byPath.has(identity.pathKey)) byPath.set(identity.pathKey, identity);
    if (!byStem.has(identity.stem)) byStem.set(identity.stem, identity);
  }
  return { byPermalink, byTitle, byPath, byStem };
}

export function buildIdentity(note: StoreNote): NoteIdentity {
  const declaredTitle = note.frontMatter?.fields.get("title") || null;
  const declaredPermalink = note.frontMatter?.fields.get("permalink") || null;
  // Effective permalink follows the docs' default chain: kebab-case of the
  // title, which itself defaults to the filename stem.
  const permalink = declaredPermalink ?? kebabCase(declaredTitle ?? note.stem);
  return {
    note,
    permalink: normalizeLinkKey(permalink),
    title: declaredTitle,
    pathKey: normalizeLinkKey(stripMd(note.relPath)),
    stem: normalizeLinkKey(stripMd(note.stem)),
  };
}

/**
 * Resolve one link target against the index, trying the documented stages in
 * order and returning the first hit — or null when nothing matches anywhere,
 * which is what store.links reports.
 */
export function resolveWikilink(target: string, index: LinkIndex): LinkResolution | null {
  const key = normalizeLinkKey(target);
  const bare = normalizeLinkKey(stripMd(target));
  const permalink = index.byPermalink.get(key);
  if (permalink !== undefined) return { identity: permalink, stage: "permalink" };
  const title = index.byTitle.get(key);
  if (title !== undefined) return { identity: title, stage: "title" };
  const path = index.byPath.get(key) ?? index.byPath.get(bare);
  if (path !== undefined) return { identity: path, stage: "path" };
  const stem = index.byStem.get(key) ?? index.byStem.get(bare);
  if (stem !== undefined) return { identity: stem, stage: "stem" };
  return null;
}
