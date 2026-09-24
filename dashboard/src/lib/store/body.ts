import { StoreError } from "./errors";
import type { Observation } from "./types";

/** Body of a note: prose content plus the modeled Observations/Relations sections. */
export interface ParsedBody {
  /** Prose markdown — everything outside the two modeled sections. */
  content: string;
  observations: Observation[];
  /** Wikilink inner text exactly as written (may include a `|display` alias). */
  relations: Array<{ predicate: string; target: string }>;
}

const OBSERVATIONS_HEADING = /^##\s+Observations\s*$/;
const RELATIONS_HEADING = /^##\s+Relations\s*$/;
const ANY_HEADING = /^#{1,6}\s+/;
const LIST_ITEM = /^-\s+(.*)$/;
const OBSERVATION_ITEM = /^-\s+\[([^\]]+)\]\s*(.*)$/;
const RELATION_ITEM = /^-\s+(.+?)\s+\[\[([^\]]+)\]\]\s*$/;

function parseObservationLine(line: string, lineNo: number): Observation {
  const m = OBSERVATION_ITEM.exec(line);
  if (!m) {
    throw new StoreError(
      "PARSE_ERROR",
      `Line ${lineNo}: observations must match "- [category] fact #tag", got: ${line.trim()}`,
    );
  }
  const category = m[1].trim();
  const tokens = m[2].split(/\s+/);
  const tags: string[] = [];
  const kept: string[] = [];
  for (const token of tokens) {
    if (token.startsWith("#") && token.length > 1) {
      tags.push(token.slice(1));
    } else if (token !== "") {
      kept.push(token);
    }
  }
  return { category, content: kept.join(" "), tags };
}

function parseRelationLine(line: string, lineNo: number): { predicate: string; target: string } {
  const m = RELATION_ITEM.exec(line);
  if (!m) {
    throw new StoreError(
      "PARSE_ERROR",
      `Line ${lineNo}: relations must match "- predicate [[Target]]", got: ${line.trim()}`,
    );
  }
  return { predicate: m[1].trim(), target: m[2].trim() };
}

/**
 * Parse a note body. The `## Observations` and `## Relations` sections are
 * modeled; every other line is prose and is preserved byte-for-byte in
 * `content`. Grammar violations inside the modeled sections throw PARSE_ERROR
 * with a line number — malformed files surface in Health, never crash.
 */
export function parseBody(body: string): ParsedBody {
  const lines = body.split(/(?<=\n)/);
  const contentLines: string[] = [];
  const observations: Observation[] = [];
  const relations: Array<{ predicate: string; target: string }> = [];

  // section: null | "observations" | "relations"
  let section: "observations" | "relations" | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    // Lookbehind-split lines keep their trailing "\n"; the `$` in the item
    // grammars matches only at the true end of the string, never before a
    // trailing newline — so every pattern below is tested against the line
    // WITHOUT its newline. Prose lines are pushed raw to keep byte fidelity.
    const text = line.trimEnd();

    if (OBSERVATIONS_HEADING.test(text)) {
      section = "observations";
      continue;
    }
    if (RELATIONS_HEADING.test(text)) {
      section = "relations";
      continue;
    }
    if (section && ANY_HEADING.test(text)) {
      section = null; // a different heading ends the modeled section
      contentLines.push(line);
      continue;
    }

    if (section === null) {
      contentLines.push(line);
      continue;
    }

    if (text === "") continue; // blank separators inside a section

    const item = LIST_ITEM.exec(text);
    if (!item) {
      throw new StoreError(
        "PARSE_ERROR",
        `Line ${lineNo}: unexpected content inside the ${section === "observations" ? "Observations" : "Relations"} section: ${text.trim()}`,
      );
    }
    if (section === "observations") {
      observations.push(parseObservationLine(text, lineNo));
    } else {
      relations.push(parseRelationLine(text, lineNo));
    }
  }

  const content = contentLines.join("").replace(/^\n+/, "").replace(/\n+$/, "");
  return { content, observations, relations };
}

export function renderObservation(o: Observation): string {
  const head = `- [${o.category}]${o.content ? " " + o.content : ""}`;
  return head + o.tags.map((t) => ` #${t}`).join("");
}

export function renderRelation(r: { predicate: string; target: string }): string {
  return `- ${r.predicate} [[${r.target}]]`;
}

/**
 * Rebuild the body from parsed parts. Prose is kept as-is; the modeled
 * sections are re-rendered canonically from the arrays. For a file that was
 * written canonically, this is the exact inverse of `parseBody`.
 */
export function renderBody(parsed: ParsedBody): string {
  const parts: string[] = [];
  const content = parsed.content.trim();
  if (content !== "") parts.push(content);
  if (parsed.observations.length > 0) {
    parts.push(
      "## Observations\n\n" + parsed.observations.map(renderObservation).join("\n"),
    );
  }
  if (parsed.relations.length > 0) {
    parts.push(
      "## Relations\n\n" + parsed.relations.map(renderRelation).join("\n"),
    );
  }
  // Leading "\n" is the blank line between the closing `---` fence and the
  // body — files in the wild carry it, so the renderer must too for
  // byte-identical round-trips.
  return parts.length > 0 ? "\n" + parts.join("\n\n") + "\n" : "";
}
