// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Minimal YAML scalar emit/parse for the note frontmatter subset this server
// writes and reads. Notes are consumed by basic-memory (real YAML parser), so
// emitted syntax must be valid YAML; parsed syntax only needs to cover what
// this server and basic-memory write.

/** Emit a YAML scalar: plain when unambiguously safe, JSON-quoted otherwise
 * (a JSON string is a valid YAML flow scalar). */
export function yamlScalar(value: string): string {
  if (/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(value)) return value;
  return JSON.stringify(value);
}

/** Emit a YAML flow list of tags: `[web, inkandswitch]`. */
export function yamlTags(values: string[]): string {
  return `[${values.map(yamlScalar).join(", ")}]`;
}

export type Frontmatter = Record<string, string | string[]>;

export interface ParsedNoteFile {
  frontmatter: Frontmatter;
  /** Body with the frontmatter block removed, trimmed of leading newlines. */
  body: string;
}

const KEY_LINE = /^([A-Za-z0-9_-]+):\s*(.*)$/;

/**
 * Line-based frontmatter parser for the simple `key: value` shape (with flow
 * lists). Multi-line YAML values never match a key line and are skipped —
 * good enough for indexing, and failures degrade to filename-derived
 * metadata rather than breaking recall.
 */
export function parseFrontmatter(raw: string): ParsedNoteFile | null {
  if (!raw.startsWith("---")) return null;
  const lines = raw.split("\n");
  if (lines[0]?.trim() !== "---") return null;

  const frontmatter: Frontmatter = {};
  let closeIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line !== undefined && line.trim() === "---") {
      closeIndex = i;
      break;
    }
    if (line === undefined) continue;
    const match = KEY_LINE.exec(line);
    if (!match) continue;
    const key = match[1];
    const value = match[2] ?? "";
    if (key === undefined) continue;
    if (value.startsWith("[") && value.endsWith("]")) {
      const inner = value.slice(1, -1).trim();
      frontmatter[key] = inner === "" ? [] : splitFlowList(inner);
    } else {
      frontmatter[key] = unquoteScalar(value);
    }
  }
  if (closeIndex === -1) return null;

  const body = lines
    .slice(closeIndex + 1)
    .join("\n")
    .replace(/^\n+/, "");
  return { frontmatter, body };
}

/** Split a YAML flow list body on top-level commas, honoring quotes. */
function splitFlowList(inner: string): string[] {
  const out: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ",") {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out.filter((s) => s !== "");
}

function unquoteScalar(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    try {
      // JSON strings are valid YAML double-quoted scalars.
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}
