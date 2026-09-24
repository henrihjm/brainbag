import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { StoreError } from "./errors";
import type { UnknownFrontmatterKey } from "./types";

/** Modeled frontmatter fields plus unknown keys with their verbatim source text. */
export interface FrontmatterData {
  title: string | null;
  type: string | null;
  tags: string[];
  permalink: string | null;
  unknown: UnknownFrontmatterKey[];
}

/** Split a raw file into frontmatter YAML text (between the fences) and the body. */
export interface SplitResult {
  /** YAML text between the `---` fences, or null when the file has no frontmatter. */
  frontmatterRaw: string | null;
  /** Everything after the closing fence (or the whole file when there is none). */
  body: string;
}

const OPEN_FENCE = /^---\r?\n/;
const CLOSE_FENCE = /^---(?:\r?\n)?$/;

export function splitFrontmatter(rawFile: string): SplitResult {
  const lines = rawFile.split(/(?<=\n)/);
  // Tolerate leading blank/whitespace-only lines, and whitespace before the
  // opening fence itself ("  ---\n").
  let start = 0;
  while (start < lines.length && lines[start].trim() === "") start++;
  if (!OPEN_FENCE.test((lines[start] ?? "").trimStart())) {
    return { frontmatterRaw: null, body: rawFile };
  }
  for (let i = start + 1; i < lines.length; i++) {
    if (CLOSE_FENCE.test(lines[i])) {
      return { frontmatterRaw: lines.slice(start + 1, i).join(""), body: lines.slice(i + 1).join("") };
    }
  }
  throw new StoreError("PARSE_ERROR", "Frontmatter block is never closed");
}

function defaults(): FrontmatterData {
  return { title: null, type: null, tags: [], permalink: null, unknown: [] };
}

function asStringOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

/**
 * Split YAML text into top-level key blocks, preserving each block's raw lines
 * (comments and blank lines attach to the block they precede). This is what
 * makes unknown keys byte-for-byte preservable.
 */
function splitTopLevelBlocks(yamlText: string): Array<{ key: string; raw: string }> {
  const blocks: Array<{ key: string; raw: string }> = [];
  let pending = ""; // comments/blanks before the first top-level key
  let current: { key: string; raw: string } | null = null;

  for (const line of yamlText.split(/(?<=\n)/)) {
    const isTopLevelKey = /^[^\s#][^:]*:(?:\s|$)/.test(line);
    if (isTopLevelKey) {
      if (current) blocks.push(current);
      current = { key: line.slice(0, line.indexOf(":")).trim(), raw: pending + line };
      pending = "";
    } else if (current) {
      current.raw += line;
    } else {
      pending += line;
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

const KNOWN_KEYS = new Set(["title", "type", "tags", "permalink"]);

/**
 * Parse frontmatter YAML into known fields plus unknown keys with their raw
 * source text. Throws PARSE_ERROR on invalid YAML.
 */
export function parseFrontmatter(yamlText: string): FrontmatterData {
  if (yamlText.trim() === "") return defaults();

  let doc: unknown;
  try {
    doc = parseYaml(yamlText);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new StoreError("PARSE_ERROR", `Invalid frontmatter YAML: ${detail}`);
  }
  if (doc === null || doc === undefined) return defaults();
  if (typeof doc !== "object" || Array.isArray(doc)) {
    throw new StoreError("PARSE_ERROR", "Frontmatter must be a YAML mapping");
  }
  const map = doc as Record<string, unknown>;

  const tagsValue = map.tags;
  let tags: string[];
  if (tagsValue === null || tagsValue === undefined) {
    tags = [];
  } else if (Array.isArray(tagsValue)) {
    tags = tagsValue.map((t) => String(t));
  } else if (typeof tagsValue === "string") {
    tags = [tagsValue]; // tolerate a single scalar tag
  } else {
    throw new StoreError("PARSE_ERROR", `Frontmatter "tags" must be a list`);
  }

  const unknown = splitTopLevelBlocks(yamlText)
    .filter((b) => !KNOWN_KEYS.has(b.key))
    .map<UnknownFrontmatterKey>(({ key, raw }) => ({ key, raw }));

  return {
    title: asStringOrNull(map.title),
    type: asStringOrNull(map.type),
    tags,
    permalink: asStringOrNull(map.permalink),
    unknown,
  };
}

/** Render the frontmatter YAML text (no fences): known keys canonically, unknown keys verbatim. */
export function renderFrontmatter(data: FrontmatterData): string {
  const known: Record<string, unknown> = {
    title: data.title ?? "",
    type: data.type ?? "note",
    tags: data.tags,
  };
  if (data.permalink) known.permalink = data.permalink;

  let text = stringifyYaml(known, { lineWidth: 0 });
  for (const u of data.unknown) {
    text += u.raw.endsWith("\n") || u.raw === "" ? u.raw : u.raw + "\n";
  }
  return text;
}

/** True when the modeled fields are identical — the cue to reuse raw frontmatter verbatim. */
export function knownFieldsEqual(a: FrontmatterData, b: FrontmatterData): boolean {
  return (
    a.title === b.title &&
    a.type === b.type &&
    a.permalink === b.permalink &&
    a.tags.length === b.tags.length &&
    a.tags.every((t, i) => t === b.tags[i])
  );
}
