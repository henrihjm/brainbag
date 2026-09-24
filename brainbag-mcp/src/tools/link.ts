import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrainbagConfig } from "../config.js";
import type { BodyLine } from "../grammar.js";
import { resolveNoteRef } from "../resolve.js";
import { errorResult, jsonResult, toolErrorMessage } from "../results.js";
import { writeNote } from "../store.js";

/**
 * link — add or remove a `- <relation> [[Target]]` line between notes, the
 * workflow upstream leaves to hand-authored Markdown. Adding is idempotent
 * and keeps relation lines contiguous; a dangling target is allowed (upstream
 * indexes bare wikilinks, so the graph tolerates forward references) but
 * warned in the result.
 */

export type LinkAction = "added" | "exists" | "removed" | "absent";

export interface LinkResult {
  /** Absolute path of the edited source note — the citation convention. */
  source: string;
  /** The wikilink target as written into the note. */
  target: string;
  relation: string;
  action: LinkAction;
  /** Present when the target resolved to no note in the store. */
  warning?: string;
}

export interface LinkInput {
  from: string;
  to: string;
  relation?: string;
  remove?: boolean;
}

function isMatchingRelation(
  line: BodyLine,
  relation: string,
  target: string,
): boolean {
  return (
    line.kind === "relation" && line.relation === relation && line.target === target
  );
}

/**
 * Add or remove a relation line on the source note. The target is canonical
 * to the linked note's title when it resolves (a wikilink on the title is
 * Obsidian-canonical), or written verbatim when it dangles. Idempotent in
 * both directions: a second identical add is "exists", a remove of an absent
 * relation is "absent" — neither rewrites the file.
 */
export async function linkRelation(
  storeDir: string,
  input: LinkInput,
): Promise<LinkResult> {
  const relation = input.relation?.trim() || "relates_to";
  const toRef = input.to.trim();

  const source = await resolveNoteRef(storeDir, input.from);

  let warning: string | undefined;
  let target: string;
  try {
    const resolvedTarget = await resolveNoteRef(storeDir, toRef);
    target =
      resolvedTarget.note.note.frontmatter.title.trim() || toRef;
  } catch {
    target = toRef;
    warning = `target ${JSON.stringify(toRef)} not found in the store — linked anyway (dangling reference; create the note to complete the edge)`;
  }

  const lines = source.note.note.lines;
  const matches = (line: BodyLine): boolean =>
    isMatchingRelation(line, relation, target);

  if (input.remove === true) {
    if (!lines.some(matches)) {
      return { source: source.note.absolutePath, target, relation, action: "absent" };
    }
    await writeNote(storeDir, source.note.relPath, {
      ...source.note.note,
      lines: lines.filter((line) => !matches(line)),
    });
    return {
      source: source.note.absolutePath,
      target,
      relation,
      action: "removed",
      ...(warning !== undefined ? { warning } : {}),
    };
  }

  if (lines.some(matches)) {
    return {
      source: source.note.absolutePath,
      target,
      relation,
      action: "exists",
      ...(warning !== undefined ? { warning } : {}),
    };
  }

  // Insert after the last existing relation line so relations stay contiguous;
  // a note with no relations yet starts its relations block at the end of the
  // body. This is the "create the section when absent" case — the grammar
  // keeps relations as bare body lines, no heading.
  const relationLine: BodyLine = { kind: "relation", relation, target };
  let insertAfter = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]?.kind === "relation") {
      insertAfter = i;
      break;
    }
  }
  const next =
    insertAfter === -1
      ? [...lines, relationLine]
      : [
          ...lines.slice(0, insertAfter + 1),
          relationLine,
          ...lines.slice(insertAfter + 1),
        ];
  await writeNote(storeDir, source.note.relPath, {
    ...source.note.note,
    lines: next,
  });
  return {
    source: source.note.absolutePath,
    target,
    relation,
    action: "added",
    ...(warning !== undefined ? { warning } : {}),
  };
}

export const LinkInputSchema = {
  from: z
    .string()
    .min(1)
    .describe(
      "Title, permalink, or store path of the note the relation starts from (an absolute path as cited by recall works)",
    ),
  to: z
    .string()
    .min(1)
    .describe(
      "Title, permalink, or store path of the note the relation points at; a name that matches no note is linked as-is, with a warning",
    ),
  relation: z
    .string()
    .min(1)
    .default("relates_to")
    .describe("Single-word relation type, e.g. relates_to, contradicts"),
  remove: z
    .boolean()
    .default(false)
    .describe("Remove the relation line instead of adding it"),
} as const;

/** Register the link tool on the server. */
export function registerLinkTool(
  server: McpServer,
  config: BrainbagConfig,
): void {
  server.registerTool(
    "link",
    {
      title: "Link two notes",
      description:
        "Add or remove a relation line `- <relation> [[Target]]` between two notes in the shared store. " +
        "Adding twice changes nothing (idempotent); removing a relation that is not there changes nothing. " +
        "A target that matches no note is allowed but reported with a warning — forward references are part of the graph model.",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: LinkInputSchema,
    },
    async (input) => {
      try {
        return jsonResult(await linkRelation(config.storeDir, input));
      } catch (error) {
        return errorResult(toolErrorMessage(error));
      }
    },
  );
}
