/**
 * Builds the note body for a capture: one minimal frontmatter block preserving
 * the noun-like title, then the raw text. Permalinks and modified timestamps
 * stay basic-memory's property — the watcher backfills them on first touch.
 */
export function buildNoteBody(title: string, text: string): string {
  return `---\ntitle: ${yamlDoubleQuoted(title)}\ntype: note\nsource: brainbag-pwa\n---\n\n${text.trimEnd()}\n`;
}

/**
 * JSON string literals are valid YAML double-quoted scalars (YAML 1.2 is a
 * JSON superset), so this safely quotes titles containing `:`, `#`, or quotes.
 */
function yamlDoubleQuoted(value: string): string {
  return JSON.stringify(value);
}
