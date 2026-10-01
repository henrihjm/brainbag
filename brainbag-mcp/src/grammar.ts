// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import { parse as yamlParse, stringify as yamlStringify } from "yaml";

/**
 * The upstream Basic Memory Markdown grammar, rendered and parsed here as a
 * file-format contract (clean-room — never by importing `basic_memory`):
 *
 * - YAML frontmatter: `title`, `type`, `permalink`, optional `tags`.
 * - Observations: `- [category] text` lines.
 * - Relations: `- relates_to [[Target]]` lines; the bare `- [[Target]]` form
 *   is upstream's implicit `links_to` relation.
 *
 * Reference: research report art_EvVWp2GR §2.3 (upstream README + docs).
 */

/** Frontmatter of an upstream-grammar note. */
export interface NoteFrontmatter {
  title: string;
  /** Note kind, e.g. `decision`. Optional: humans may omit it. */
  type?: string;
  permalink: string;
  tags: string[];
}

/**
 * One body line. Observations and relations are the grammar's structured
 * lines; anything else (prose, blank lines) is preserved verbatim so a
 * parse → render round-trip never rewrites a human's note.
 */
export type BodyLine =
  | { kind: "observation"; category: string; text: string }
  | { kind: "relation"; relation: string; target: string }
  | { kind: "other"; text: string };

/** A whole note as the grammar sees it. */
export interface NoteLike {
  frontmatter: NoteFrontmatter;
  /** Extra frontmatter keys, preserved on round-trip (e.g. upstream `metadata`). */
  extraFrontmatter?: Record<string, unknown>;
  lines: BodyLine[];
}

/** Thrown when a note cannot be rendered to valid upstream grammar. */
export class NoteRenderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteRenderError";
  }
}

/**
 * Kebab-case permalink from a title: ASCII-folded (diacritics stripped —
 * permalinks are also wikilink targets, where ASCII is safest), lowercased,
 * runs of non-alphanumerics collapsed to one dash. Falls back to `note`.
 */
export function slugifyPermalink(title: string): string {
  const folded = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const slug = folded
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "note";
}

/**
 * A YAML scalar safe to emit on one frontmatter line. The `yaml` package
 * decides quoting (e.g. values containing `:` or reserved scalars), so we
 * never hand-roll quoting rules. Multi-line values have no place on one
 * frontmatter line — they are rejected instead of silently corrupted.
 */
function yamlScalar(value: string): string {
  const rendered = yamlStringify(value).trimEnd();
  if (rendered.includes("\n")) {
    throw new NoteRenderError(
      `frontmatter value must be single-line, got ${JSON.stringify(value)}`,
    );
  }
  return rendered;
}

const BARE_RELATION = /^[A-Za-z][\w-]*$/;

function renderRelationLine(relation: string, target: string): string {
  // Upstream indexes the bare `- [[Target]]` form as the `links_to` relation;
  // rendering it bare keeps those notes byte-stable under round-trip.
  if (relation === "links_to") {
    return `- [[${target}]]`;
  }
  const token = BARE_RELATION.test(relation) ? relation : `"${relation}"`;
  return `- ${token} [[${target}]]`;
}

function renderLine(line: BodyLine): string {
  switch (line.kind) {
    case "observation":
      return line.text === ""
        ? `- [${line.category}]`
        : `- [${line.category}] ${line.text}`;
    case "relation":
      return renderRelationLine(line.relation, line.target);
    case "other":
      return line.text;
  }
}

/**
 * Render a note to upstream grammar. Canonical shape: frontmatter block
 * (title, type, permalink, tags, then extras), one blank line, body lines in
 * order, final newline. Empty body ends right after the frontmatter fence.
 */
export function renderNote(note: NoteLike): string {
  const fm = note.frontmatter;
  const out: string[] = ["---"];
  out.push(`title: ${yamlScalar(fm.title)}`);
  if (fm.type !== undefined) {
    out.push(`type: ${yamlScalar(fm.type)}`);
  }
  out.push(`permalink: ${yamlScalar(fm.permalink)}`);
  if (fm.tags.length > 0) {
    out.push(`tags: [${fm.tags.map((tag) => yamlScalar(tag)).join(", ")}]`);
  }
  for (const [key, value] of Object.entries(note.extraFrontmatter ?? {})) {
    if (!/^[A-Za-z_][\w-]*$/.test(key)) {
      throw new NoteRenderError(
        `unsupported extra frontmatter key ${JSON.stringify(key)}`,
      );
    }
    out.push(`${key}: ${yamlStringify(value).trimEnd()}`);
  }
  out.push("---");

  if (note.lines.length === 0) {
    return `${out.join("\n")}\n`;
  }
  return `${out.join("\n")}\n\n${note.lines.map(renderLine).join("\n")}\n`;
}

/** Thrown when note text is not valid enough upstream grammar. */
export class NoteParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoteParseError";
  }
}

const OBSERVATION = /^- \[([^\]]*)\](?: (.*))?$/;
const BARE_WIKILINK = /^- \[\[([^\]]+)\]\]$/;
const TYPED_RELATION = /^- ("([^"]+)"|[A-Za-z][\w-]*) \[\[([^\]]+)\]\]$/;

/**
 * Classify one body line: an observation, a relation, or anything else. The
 * fallback is deliberate — the grammar coexists with arbitrary Markdown
 * (headings, prose, code fences), so unknown lines are preserved verbatim
 * rather than rejected.
 */
export function classifyLine(line: string): BodyLine {
  const observation = OBSERVATION.exec(line);
  if (observation !== null) {
    return {
      kind: "observation",
      category: observation[1]?.trim() ?? "",
      text: observation[2]?.trim() ?? "",
    };
  }
  const bare = BARE_WIKILINK.exec(line);
  if (bare !== null) {
    return { kind: "relation", relation: "links_to", target: bare[1] ?? "" };
  }
  const typed = TYPED_RELATION.exec(line);
  if (typed !== null) {
    const token = typed[1] ?? "";
    return {
      kind: "relation",
      relation: token.startsWith('"') ? (typed[2] ?? token) : token,
      target: typed[3] ?? "",
    };
  }
  return { kind: "other", text: line };
}

/**
 * Parse note text into a NoteLike. A missing or empty frontmatter block
 * yields empty defaults — the renderer supplies them on the next write —
 * while a malformed YAML block is a NoteParseError, not a silent fallback.
 */
export function parseNote(content: string): NoteLike {
  const text = content.startsWith("﻿")
    ? content.slice(1)
    : content;

  let body = text;
  let frontmatter: NoteFrontmatter = { title: "", permalink: "", tags: [] };
  let extraFrontmatter: Record<string, unknown> | undefined;
  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---", 4);
    if (end !== -1) {
      const block = text.slice(4, end);
      body = text.slice(end + 4).replace(/^\r?\n/, "");
      let parsed: unknown;
      try {
        parsed = yamlParse(block);
      } catch (error) {
        throw new NoteParseError(
          `invalid YAML frontmatter: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
      if (parsed === null || parsed === undefined) {
        // An empty frontmatter block is still a block.
        parsed = {};
      }
      if (typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new NoteParseError(
          "frontmatter must be a mapping, not a list or scalar",
        );
      }
      const map = parsed as Record<string, unknown>;
      const title = map["title"];
      const noteType = map["type"];
      const permalink = map["permalink"];
      const tags = map["tags"];
      if (
        title !== undefined && typeof title !== "string" ||
        permalink !== undefined && typeof permalink !== "string" ||
        noteType !== undefined && typeof noteType !== "string"
      ) {
        throw new NoteParseError(
          "frontmatter keys title, type, and permalink must be strings",
        );
      }
      if (tags !== undefined && !isStringArray(tags)) {
        throw new NoteParseError(
          "frontmatter key tags must be a list of strings",
        );
      }
      frontmatter = {
        title: title ?? "",
        permalink: permalink ?? "",
        tags: tags ?? [],
        ...(noteType !== undefined ? { type: noteType } : {}),
      };
      extraFrontmatter = Object.fromEntries(
        Object.entries(map).filter(
          ([key]) => !["title", "type", "permalink", "tags"].includes(key),
        ),
      );
    }
  }

  const rawLines = body
    .split("\n")
    .map((line) => line.replace(/\r$/, ""));
  // The blank separator between the frontmatter fence and the body is
  // scaffolding the renderer owns, not body content; and a single trailing
  // empty element is the final-newline artifact. Canonicalize both away so
  // parse(render(note)) recovers the note's lines exactly.
  while (rawLines.length > 0 && rawLines[0] === "") {
    rawLines.shift();
  }
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }
  const lines: BodyLine[] = rawLines.map((line) => classifyLine(line));
  return { frontmatter, extraFrontmatter, lines };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

