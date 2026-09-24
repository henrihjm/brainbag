import { stringify as yamlStringify } from "yaml";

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
