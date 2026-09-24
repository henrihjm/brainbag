import { readFile } from "node:fs/promises";
import path from "node:path";
import { NoteParseError, parseNote } from "./grammar.js";

/**
 * Capture templates for `remember`: each one fixes the note's frontmatter
 * `type` and its observation categories, matching the four capture categories
 * the root AGENTS.md already defines (decisions, learnings, preferences,
 * project context).
 *
 * Built-ins live in code. A user overrides one by filename: dropping
 * `<BRAINBAG_STATE>/templates/<name>.md` — an ordinary upstream-grammar note
 * (no template grammar of its own) — replaces the built-in of the same name.
 * The frontmatter `type` fixes the note type; the body's `- [category]`
 * observation lines fix the categories.
 */

export const TEMPLATE_NAMES = [
  "decision",
  "learning",
  "preference",
  "context",
] as const;

export type TemplateName = (typeof TEMPLATE_NAMES)[number];

/** A capture template: note type plus ordered observation categories. */
export interface CaptureTemplate {
  readonly name: string;
  /** Frontmatter `type` the rendered note carries. */
  readonly noteType: string;
  /**
   * Observation categories, in template order. Content lines map onto them
   * positionally: line i gets categories[min(i, length - 1)].
   */
  readonly categories: readonly string[];
}

export const BUILT_IN_TEMPLATES: Record<TemplateName, CaptureTemplate> = {
  decision: { name: "decision", noteType: "decision", categories: ["decision"] },
  learning: { name: "learning", noteType: "learning", categories: ["learning"] },
  preference: {
    name: "preference",
    noteType: "preference",
    categories: ["preference"],
  },
  context: { name: "context", noteType: "context", categories: ["context"] },
};

/** Thrown when a template is unknown or an override file is unusable. */
export class TemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateError";
  }
}

export function isTemplateName(value: string): value is TemplateName {
  return (TEMPLATE_NAMES as readonly string[]).includes(value);
}

const TEMPLATE_DIR = "templates";

function overridePath(stateDir: string, name: string): string {
  return path.join(stateDir, TEMPLATE_DIR, `${name}.md`);
}

/**
 * Parse an override file into a capture template. An override is an ordinary
 * upstream-grammar note: frontmatter `type` fixes the note type; the body's
 * observation lines fix the categories, deduplicated in order of appearance.
 */
export function parseTemplateOverride(
  name: string,
  filePath: string,
  content: string,
): CaptureTemplate {
  let note;
  try {
    note = parseNote(content);
  } catch (error) {
    if (error instanceof NoteParseError) {
      throw new TemplateError(`template override ${filePath}: ${error.message}`);
    }
    throw error;
  }
  const noteType = note.frontmatter.type;
  if (noteType === undefined || noteType.trim() === "") {
    throw new TemplateError(
      `template override ${filePath}: frontmatter must set a non-empty "type"`,
    );
  }
  const categories = [
    ...new Set(
      note.lines.flatMap((line) =>
        line.kind === "observation" && line.category.trim() !== ""
          ? [line.category.trim()]
          : [],
      ),
    ),
  ];
  if (categories.length === 0) {
    throw new TemplateError(
      `template override ${filePath}: body must contain at least one observation line like "- [decision] text"`,
    );
  }
  return { name, noteType: noteType.trim(), categories };
}

/**
 * Load a capture template by name: an override file in
 * `<BRAINBAG_STATE>/templates/<name>.md` replaces the built-in by filename;
 * otherwise the built-in applies. An unknown name is a TemplateError listing
 * the available set — never a silent fallback.
 */
export async function loadCaptureTemplate(
  name: string,
  stateDir: string,
): Promise<CaptureTemplate> {
  if (!isTemplateName(name)) {
    throw new TemplateError(
      `unknown template ${JSON.stringify(name)} — available templates: ${TEMPLATE_NAMES.join(", ")}`,
    );
  }
  const override = overridePath(stateDir, name);
  let content: string;
  try {
    content = await readFile(override, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return BUILT_IN_TEMPLATES[name];
    }
    throw new TemplateError(
      `cannot read template override ${override}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
  return parseTemplateOverride(name, override, content);
}

/**
 * Keyword-scored template selection for captures that omit `template`.
 * Highest match count wins; the fixed rule order breaks ties (a capture that
 * reads as both decision and learning is captured as decision), and a
 * zero-everywhere score falls back to `context` — the generic bucket.
 */
const SELECTION_RULES: ReadonlyArray<{ name: TemplateName; patterns: RegExp[] }> = [
  {
    name: "decision",
    patterns: [
      /\bdecisions?\b/,
      /\bdecide[ds]?\b/,
      /\bdeciding\b/,
      /\bcho[os]e[ns]?\b/,
      /\bchoosing\b/,
      /\btrade-?offs?\b/,
      /\bgo(ing)? with\b/,
      /\bagree(d|ment)?\b/,
    ],
  },
  {
    name: "learning",
    patterns: [
      /\blearn(t|ed|ing|s)?\b/,
      /\blessons?\b/,
      /\bturn(s|ed)? out\b/,
      /\bdiscover(s|ed)?\b/,
      /\binsights?\b/,
      /\breali[sz]ed\b/,
      /\broot cause\b/,
      /\bgotchas?\b/,
      /\bbugs?\b/,
      /\bpitfalls?\b/,
    ],
  },
  {
    name: "preference",
    patterns: [
      /\bprefer(s|red|ence|ences)?\b/,
      /\bfavo?rites?\b/,
      /\balways\b/,
      /\bnever\b/,
      /\bconventions?\b/,
      /\bstyle\b/,
      /\btastes?\b/,
      /\bhabits?\b/,
      /\bdon'?t like\b/,
      /\bi like\b/,
    ],
  },
  {
    name: "context",
    patterns: [
      /\bcontext\b/,
      /\bprojects?\b/,
      /\bteam\b/,
      /\bcurrent(ly)?\b/,
      /\bworking on\b/,
      /\bbackground\b/,
      /\bgoals?\b/,
      /\bstatus\b/,
      /\broadmap\b/,
      /\boverview\b/,
    ],
  },
];

/**
 * Pick a template name from raw content. Pure and deterministic: the same
 * content always selects the same template, and the result is reported back
 * as `template_used` so the calling model can correct it in the next call.
 */
export function selectTemplate(content: string): TemplateName {
  const text = content.toLowerCase();
  let best: TemplateName = "context";
  let bestScore = 0;
  for (const rule of SELECTION_RULES) {
    const score = rule.patterns.reduce(
      (count, pattern) =>
        count + (text.match(new RegExp(pattern.source, "gi"))?.length ?? 0),
      0,
    );
    if (score > bestScore) {
      best = rule.name;
      bestScore = score;
    }
  }
  return best;
}

const MAX_TITLE_LENGTH = 60;

/**
 * Derive a noun-phrase-ish title from raw content: the first non-blank line,
 * stripped of Markdown markers, collapsed, truncated at a word boundary, and
 * shorn of trailing punctuation. Best effort by design — `remember` reports
 * the title it used, and an explicit `title` input always wins.
 */
export function deriveTitle(content: string): string {
  const firstLine = content
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine === undefined) {
    return "Note";
  }
  const stripped = firstLine
    .replace(/^#+\s*/, "")
    .replace(/^[-*+>]\s*/, "")
    .replace(/^\(?\d+[.)]\s*/, "")
    .replace(/^[*_`]+/, "")
    .replace(/[*_`]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  const truncated =
    stripped.length > MAX_TITLE_LENGTH
      ? stripped.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, "").trim()
      : stripped;
  const cleaned = truncated.replace(/[\s.,;:!?"']+$/, "").trim();
  return cleaned.length > 0 ? cleaned : "Note";
}
