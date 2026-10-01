// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import type { CaptureKind, CaptureRequest } from "./types.js";
import { captureHash } from "./dedupe.js";
import { domainFromUrl } from "./domain.js";
import { yamlScalar, yamlTags } from "./yaml.js";

// Composition of capture notes, per the repo's AGENTS.md conventions:
// noun-like title, kebab-case permalink with a `-2` collision suffix, `type`,
// tags including the source domain, ISO `created`, then a body with a
// provenance line, the summary, the quoted selection, and a `[source]`
// observation. All functions here are pure and deterministic.

export const PERMALINK_PREFIX = "web";
const MAX_TITLE_LENGTH = 120;
const MAX_SLUG_LENGTH = 80;

export type PermalinkTaken = (permalink: string) => boolean;

export interface ComposedNote {
  title: string;
  domain: string;
  permalink: string;
  /** Vault-relative path for the note file, e.g. `web/local-first-software.md`. */
  relPath: string;
  createdIso: string;
  sourceHash: string;
  tags: string[];
  /** Complete file content: frontmatter block plus body. */
  content: string;
}

/** Collapse whitespace, strip one layer of surrounding quotes, cap length. */
export function composeTitle(sourceTitle: string, domain: string): string {
  let title = sourceTitle.trim().replace(/\s+/g, " ");
  title = stripSurroundingQuotes(title);
  title = capAtWord(title, MAX_TITLE_LENGTH);
  if (title === "") title = `Web capture from ${domain}`;
  return title;
}

function stripSurroundingQuotes(title: string): string {
  const pairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ["\u201c", "\u201d"],
    ["\u2018", "\u2019"],
  ];
  for (const [open, close] of pairs) {
    if (title.length >= 2 && title.startsWith(open) && title.endsWith(close)) {
      return title.slice(1, -1).trim();
    }
  }
  return title;
}

function capAtWord(title: string, max: number): string {
  if (title.length <= max) return title;
  const cut = title.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  // Prefer breaking at a word boundary; only when the first word alone
  // exceeds the budget, cut hard.
  return lastSpace >= 40 ? cut.slice(0, lastSpace) : cut;
}

/** Kebab-case slug: accent-folded, lowercase, apostrophes dropped. */
export function slugifyTitle(title: string): string {
  const folded = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  const slug = folded
    .toLowerCase()
    .replace(/['\u2019\u2018]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, "");
  return slug === "" ? "note" : slug;
}

/**
 * First free permalink under `web/`, appending `-2`, `-3`, … on collision.
 * `taken` consults both the vault index and the filesystem, so a permalink is
 * never reused even across index staleness.
 */
export function nextPermalink(slug: string, taken: PermalinkTaken): string {
  const candidate = `${PERMALINK_PREFIX}/${slug}`;
  if (!taken(candidate)) return candidate;
  for (let n = 2; ; n++) {
    const suffixed = `${PERMALINK_PREFIX}/${slug}-${n}`;
    if (!taken(suffixed)) return suffixed;
  }
}

/** `web` + source domain + user tags, normalized to kebab and deduped. */
export function composeTags(userTags: string[], domain: string): string[] {
  // Domains are case-insensitive; tags are conventionally lowercase.
  const base = ["web", domain.toLowerCase()];
  const normalized = userTags.map((tag) =>
    tag
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
  );
  return [...new Set([...base, ...normalized].filter((t) => t !== ""))];
}

/** ISO timestamp at second precision in UTC, e.g. `2026-09-24T21:04:11Z`. */
export function isoSecondPrecision(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export interface FrontmatterFields {
  title: string;
  permalink: string;
  tags: string[];
  createdIso: string;
  sourceHash: string;
}

export function composeFrontmatter(fields: FrontmatterFields): string {
  return [
    "---",
    `title: ${yamlScalar(fields.title)}`,
    "type: note",
    `permalink: ${yamlScalar(fields.permalink)}`,
    `tags: ${yamlTags(fields.tags)}`,
    // Emitted literally: a plain ISO timestamp is valid YAML and matches the
    // documented note format exactly.
    `created: ${fields.createdIso}`,
    `source-hash: ${fields.sourceHash}`,
    "---",
  ].join("\n");
}

export interface BodyFields {
  title: string;
  sourceUrl: string;
  domain: string;
  /** UTC date of the capture, `YYYY-MM-DD`. */
  dateIso: string;
  summary?: string;
  selectionText?: string;
  kind: CaptureKind;
}

export function composeBody(fields: BodyFields): string {
  const blocks: string[] = [];
  blocks.push(
    `> Saved from [${escapeLinkText(fields.title)}](<${fields.sourceUrl}>) on ${fields.dateIso}.`,
  );
  const summary = fields.summary?.trim();
  if (summary !== undefined && summary !== "") {
    blocks.push(`## Summary\n\n${summary}`);
  }
  const selection = fields.selectionText?.trim();
  if (fields.kind === "selection" && selection !== undefined && selection !== "") {
    blocks.push(`## Selection\n\n${blockquote(selection)}`);
  }
  blocks.push(`- [source] ${fields.domain}`);
  return blocks.join("\n\n");
}

/** Escape `[`/`]` (and backslashes) so the title is safe as link text. */
function escapeLinkText(title: string): string {
  return title.replace(/\\/g, "\\\\").replace(/[[\]]/g, "\\$&");
}

/** Multi-line blockquote with a `>` continuation on blank lines. */
function blockquote(text: string): string {
  return text
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
    .join("\n");
}

export function composeNote(
  request: CaptureRequest,
  now: Date,
  taken: PermalinkTaken,
): ComposedNote {
  const domain = domainFromUrl(request.sourceUrl);
  const title = composeTitle(request.sourceTitle, domain);
  const slug = slugifyTitle(title);
  const permalink = nextPermalink(slug, taken);
  const createdIso = isoSecondPrecision(now);
  const sourceHash = captureHash(
    request.sourceUrl,
    request.kind === "selection" ? request.selectionText : undefined,
  );
  const tags = composeTags(request.tags ?? [], domain);
  const frontmatter = composeFrontmatter({
    title,
    permalink,
    tags,
    createdIso,
    sourceHash,
  });
  const body = composeBody({
    title,
    sourceUrl: request.sourceUrl,
    domain,
    dateIso: createdIso.slice(0, 10),
    summary: request.summary,
    selectionText: request.selectionText,
    kind: request.kind,
  });
  return {
    title,
    domain,
    permalink,
    relPath: `${permalink}.md`,
    createdIso,
    sourceHash,
    tags,
    content: `${frontmatter}\n\n${body}\n`,
  };
}
