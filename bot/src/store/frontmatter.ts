import path from 'node:path';
import { stringify as stringifyYaml, parse as parseYaml } from 'yaml';
import type { Note } from '../types/vault.js';

/**
 * Front matter for bot-written notes, per basic-memory's documented
 * conventions: `title`, `type`, `tags`, `permalink`. basic-memory derives a
 * kebab-case permalink from the title; bot-written notes carry it explicitly so
 * the value is stable regardless of indexing order.
 */
export interface FrontMatterFields {
  title: string;
  type: string;
  tags: string[];
  permalink: string;
}

/**
 * Attribution context for bot-written notes (spec permission table:
 * "Front matter + footer: platform, display name, channel, UTC timestamp").
 * Parameterized — the command core supplies real values in a later PR; absent
 * attribution means the note carries no footer.
 */
export interface Attribution {
  platform: string;
  displayName: string;
  channel: string;
  /** UTC timestamp string, e.g. "2026-09-24T15:04:05Z". */
  capturedAtUtc: string;
}

/**
 * kebab-case a note title ("Deploy Rollback!" → "deploy-rollback"). Diacritics
 * fold to their base letter (NFD + strip combining marks) so "Über" and "Uber"
 * share a permalink; ASCII titles slug cleanly either way.
 */
export function permalinkFor(title: string): string {
  return title
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Render the attribution footer line appended below the note body. */
export function attributionLine(attribution: Attribution): string {
  return (
    `- [context] Captured from ${attribution.platform} channel ${attribution.channel} ` +
    `via /remember — author: ${attribution.displayName}, ${attribution.capturedAtUtc}`
  );
}

/** Compose the full note file: front matter block, body, and optional footer. */
export function buildNoteFile(
  fields: FrontMatterFields,
  body: string,
  attribution?: Attribution,
): string {
  const frontMatter = stringifyYaml(
    {
      title: fields.title,
      type: fields.type,
      tags: fields.tags,
      permalink: fields.permalink,
    },
    { lineWidth: 0 },
  );
  const trimmedBody = body.trimEnd();
  const footer =
    attribution === undefined ? null : attributionLine(attribution);
  const bodyBlock =
    footer === null ? trimmedBody : `${trimmedBody}\n\n${footer}`;
  return `---\n${frontMatter}---\n${bodyBlock}\n`;
}

/** Split a raw note file into its front matter text and body. */
export function splitFrontMatter(raw: string): {
  frontMatter: string;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (match === null) {
    return { frontMatter: '', body: raw };
  }
  return { frontMatter: match[1] ?? '', body: raw.slice(match[0].length) };
}

/** Parse front matter YAML into a plain mapping; non-mapping or broken YAML yields {}. */
export function parseFrontMatter(
  frontMatterText: string,
): Record<string, unknown> {
  if (frontMatterText.trim() === '') return {};
  try {
    const parsed: unknown = parseYaml(frontMatterText);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed)
    ) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    // Unparseable front matter: the note still reads, minus metadata. Match the
    // dev server's forgiving posture rather than failing every read.
    return {};
  }
}

/** Derive tags from parsed front matter, accepting both list and inline-array styles. */
function deriveTags(frontMatter: Record<string, unknown>): string[] {
  const raw = frontMatter['tags'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((tag): tag is string => typeof tag === 'string');
}

/** Derive the title: frontmatter title → first H1 → filename stem. */
function deriveTitle(
  frontMatter: Record<string, unknown>,
  body: string,
  absolutePath: string,
  pathLike: Pick<typeof path, 'basename'>,
): string {
  const explicit = frontMatter['title'];
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    return explicit.trim();
  }
  const heading = /^#\s+(.+?)\s*$/m.exec(body);
  if (heading?.[1] !== undefined) {
    return heading[1];
  }
  return pathLike.basename(absolutePath, '.md');
}

/** Parse a raw note file into the Note shape the route contract returns. */
export function parseNoteFile(
  raw: string,
  absolutePath: string,
  relativePath: string,
  updatedAt: number,
  pathLike: Pick<typeof path, 'basename'> = path,
): Note {
  const { frontMatter: frontMatterText, body } = splitFrontMatter(raw);
  const frontMatter = parseFrontMatter(frontMatterText);
  return {
    path: relativePath,
    title: deriveTitle(frontMatter, body, absolutePath, pathLike),
    tags: deriveTags(frontMatter),
    body,
    updatedAt,
  };
}
