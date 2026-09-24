import path from "node:path";
import { z } from "zod";
import {
  slugifyPermalink,
  type BodyLine,
  type NoteLike,
} from "../grammar.js";
import { listNotes, writeNote } from "../store.js";
import {
  deriveTitle,
  loadCaptureTemplate,
  selectTemplate,
  TEMPLATE_NAMES,
} from "../templates.js";
import type { ToolContext, ToolDefinition } from "./registry.js";

/**
 * The `remember` tool: structured capture through a template, never freeform.
 * Raw material in, an upstream-grammar note in the shared store out — the
 * template fixes the frontmatter `type` and the observation categories, the
 * store layer renders and writes it atomically.
 */

/** Zod raw shape — the SDK validates tool calls against it before run(). */
export const RememberInputShape = {
  content: z
    .string()
    .trim()
    .min(1)
    .describe(
      "The raw material to remember — prose, a decision, a learning; rendered through a capture template into upstream grammar",
    ),
  template: z
    .enum(TEMPLATE_NAMES)
    .optional()
    .describe(
      "Capture template; omitted: brainbag picks one and reports the choice in template_used",
    ),
  title: z
    .string()
    .min(1)
    .optional()
    .describe("Noun-phrase title; derived from the content when omitted"),
  tags: z
    .array(z.string().min(1))
    .optional()
    .describe("Frontmatter tags"),
  links: z
    .array(
      z.object({
        target: z
          .string()
          .min(1)
          .describe("Wikilink target — a note title or permalink"),
        relation: z.string().min(1).default("relates_to"),
      }),
    )
    .optional()
    .describe("Relations to add to the new note"),
} satisfies z.ZodRawShape;

export const RememberSchema = z.object(RememberInputShape);

/** What remember accepts: the raw tool input, before zod fills defaults. */
export type RememberInput = z.input<typeof RememberSchema>;

/** Post-parse shape with defaults filled (relation is always present). */
export type RememberArgs = z.output<typeof RememberSchema>;

/** The tool result: what landed, where, and what the store wants next. */
export interface RememberResult {
  permalink: string;
  /** Absolute path of the written note, the same citation idiom recall uses. */
  path: string;
  /** Which capture template rendered the note (the chosen one, if omitted). */
  template_used: string;
  title: string;
  next_hint: string;
}

/**
 * Strip optional wikilink brackets a caller may include — both `[[Target]]`
 * and bare `Target` render as `- relation [[Target]]`.
 */
export function normalizeWikilinkTarget(target: string): string {
  return target
    .trim()
    .replace(/^\[\[/, "")
    .replace(/\]\]$/, "")
    .trim();
}

/**
 * Each non-blank content line becomes one observation under the template's
 * categories, mapped positionally (extra lines repeat the last category) —
 * a one-line capture, the common case, renders exactly the spec's shape.
 */
function contentLines(
  content: string,
  categories: readonly string[],
): BodyLine[] {
  const lines = content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  return lines.map((text, index) => ({
    kind: "observation",
    category: categories[Math.min(index, categories.length - 1)] ?? "",
    text,
  }));
}

function relationLines(
  links: ReadonlyArray<{ target: string; relation?: string }>,
): BodyLine[] {
  // The default lives here, not only in zod: a caller that bypasses schema
  // parsing must not be able to render "undefined" into a relation line.
  return links.map((link) => ({
    kind: "relation",
    relation: link.relation ?? "relates_to",
    target: normalizeWikilinkTarget(link.target),
  }));
}

/**
 * Keep permalinks unique by suffixing `-2`, `-3`, ... against every note stem
 * in the store (case-insensitively — upstream permalinks are lowercase, and
 * remember writes filename = permalink stem). A candidate filename that
 * exists is never overwritten, matching upstream's accidental-overwrite guard.
 */
export async function dedupePermalink(
  storeDir: string,
  base: string,
): Promise<string> {
  const notes = await listNotes(storeDir);
  const stems = new Set(
    notes.map((rel) =>
      path.basename(rel, path.extname(rel)).toLowerCase(),
    ),
  );
  if (!stems.has(base.toLowerCase())) {
    return base;
  }
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!stems.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}

/**
 * The follow-up the store wants next — usually link(): a capture without
 * relations leaves the graph un-compounded, and recall is the check that a
 * capture actually surfaces.
 */
export function buildNextHint(linkCount: number): string {
  return linkCount > 0
    ? `Captured and linked to ${linkCount} target${linkCount === 1 ? "" : "s"}. ` +
        "Call recall with key terms to see how the note ranks."
    : "No links yet — call link to relate this note to related notes so the graph compounds.";
}

/** Execute remember. Pure orchestration over the store and template layers. */
export async function remember(
  input: RememberInput,
  context: ToolContext,
): Promise<RememberResult> {
  const { config } = context;
  const templateName = input.template ?? selectTemplate(input.content);
  const template = await loadCaptureTemplate(templateName, config.stateDir);
  const title = input.title ?? deriveTitle(input.content);
  const permalink = await dedupePermalink(
    config.storeDir,
    slugifyPermalink(title),
  );
  const links = input.links ?? [];
  const note: NoteLike = {
    frontmatter: {
      title,
      type: template.noteType,
      permalink,
      tags: input.tags ?? [],
    },
    lines: [...contentLines(input.content, template.categories), ...relationLines(links)],
  };
  const relPath =
    config.notesDir === ""
      ? `${permalink}.md`
      : `${config.notesDir}/${permalink}.md`;
  const absolutePath = await writeNote(config.storeDir, relPath, note);
  return {
    permalink,
    path: absolutePath,
    template_used: templateName,
    title,
    next_hint: buildNextHint(links.length),
  };
}

/** Tool registry entry: name, schema, annotations, and behavior. */
export const rememberTool: ToolDefinition = {
  name: "remember",
  title: "Remember a note",
  description:
    "Structured capture: renders raw material through a capture template " +
    "(built-ins: decision, learning, preference, context; files in " +
    "<BRAINBAG_STATE>/templates override by filename) into an " +
    "upstream-grammar Markdown note in the shared store. Omit template and " +
    "brainbag picks one, reporting the choice in template_used.",
  inputSchema: RememberInputShape,
  annotations: {
    // Writes a new note: not read-only, not destructive (never overwrites),
    // not idempotent (repeated calls create new notes), no external world.
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: (input, context) => remember(RememberSchema.parse(input), context),
};
