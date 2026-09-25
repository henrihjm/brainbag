// Pure config parse/serialize for fix application (spec: "Fix runner" —
// "Config edits merge into parsed structures and write back"). JSON keeps its
// shape (2-space indent, trailing newline); Codex's TOML round-trips through
// smol-toml — the same parser the config-parse check reads with, so what the
// doctor validated is what the fix edits.

import { parse as parseToml, stringify as stringifyToml } from "smol-toml";

export type ConfigFileFormat = "json" | "toml";

export interface ParsedConfigFile {
  format: ConfigFileFormat;
  parsed: unknown;
}

/**
 * Parse a client config into the editable form. null = unparseable in the
 * declared format — a fix never guesses structure it could not read, and the
 * config-parse check already owns that finding.
 */
export function parseConfigFile(format: ConfigFileFormat, content: string): ParsedConfigFile | null {
  try {
    return { format, parsed: format === "toml" ? parseToml(content) : JSON.parse(content) as unknown };
  } catch {
    return null;
  }
}

/** Serialize a parsed config back to file bytes. */
export function serializeConfigFile(file: ParsedConfigFile): string {
  if (file.format === "toml") return stringifyToml(file.parsed);
  return `${JSON.stringify(file.parsed, null, 2)}\n`;
}
