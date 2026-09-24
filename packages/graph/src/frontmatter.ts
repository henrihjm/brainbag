// Minimal frontmatter reader for note identity. Frontmatter is an optional
// secondary signal in the memory conventions (never required): only simple
// top-level `key: value` scalars are read here; nested YAML, lists, and the
// full field set belong to the extractor PR's frontmatter signal.

export function parseFrontmatter(markdown: string): Record<string, string> {
  const lines = markdown.split('\n')
  if ((lines[0] ?? '').trim() !== '---') return {}
  const scalars: Record<string, string> = {}
  for (const line of lines.slice(1)) {
    if (line.trim() === '---') return scalars
    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    if (match === null) continue // nested or malformed YAML — not a scalar
    const key = match[1]
    const raw = match[2]
    if (key === undefined || raw === undefined) continue
    const value = unquote(raw.trim())
    if (value !== '') scalars[key.toLowerCase()] = value
  }
  return {} // unterminated frontmatter block — treat the file as having none
}

function unquote(value: string): string {
  const quote = value.charAt(0)
  if (
    value.length >= 2 &&
    (quote === '"' || quote === "'") &&
    value.endsWith(quote)
  ) {
    return value.slice(1, -1)
  }
  return value
}
