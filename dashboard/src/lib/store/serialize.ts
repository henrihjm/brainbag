import { knownFieldsEqual, renderFrontmatter } from "./frontmatter";
import type { FrontmatterData } from "./frontmatter";
import { renderBody } from "./body";
import type { EntityInput } from "./types";

/**
 * Build the full file text for an entity.
 *
 * When `preserveFrontmatterRaw` is provided (the original YAML text from the
 * file being updated, reused when the modeled fields did not change), it is
 * used verbatim so unrelated formatting survives. Otherwise the frontmatter is
 * re-rendered canonically from the input, with unknown keys still carried
 * through byte-for-byte.
 */
export function serializeEntityFile(
  input: EntityInput,
  preserveFrontmatterRaw?: string | null,
): string {
  const fmText = preserveFrontmatterRaw ?? renderFrontmatter({
    title: input.title,
    type: input.type,
    tags: input.tags,
    permalink: input.permalink ?? null,
    unknown: input.unknownFrontmatter ?? [],
  });
  const body = renderBody({
    content: input.content,
    observations: input.observations,
    relations: input.relations,
  });
  return `---\n${fmText}---\n${body}`;
}

/** True when the update would not change any modeled frontmatter field. */
export function frontmatterUnchanged(original: FrontmatterData, input: EntityInput): boolean {
  return knownFieldsEqual(original, {
    title: input.title,
    type: input.type,
    tags: input.tags,
    permalink: input.permalink ?? null,
    unknown: [],
  });
}
