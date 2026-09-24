// Minimal frontmatter reader for note identity. Frontmatter is an optional
// secondary signal in the memory conventions (never required): only simple
// top-level `key: value` scalars are read here; nested YAML stays out of
// scope (indented keys are not scalars). The extractor's frontmatter signal
// uses parseFrontmatterFields, which adds 1-based line provenance and reads
// `tags` in every shape the upstream writer produces.

/** One field of a frontmatter block, with its 1-based line provenance. */
export interface FrontmatterField {
  value: string
  /** 1-based line of the field inside the file. */
  line: number
}

export function parseFrontmatter(markdown: string): Record<string, string> {
  const scalars: Record<string, string> = {}
  for (const [key, field] of Object.entries(parseFrontmatterFields(markdown))) {
    // `tags` is list-shaped and consumed by the extractor's frontmatter
    // signal, never a plain scalar.
    if (key !== 'tags') scalars[key] = field.value
  }
  return scalars
}

export function parseFrontmatterFields(
  markdown: string,
): Record<string, FrontmatterField> {
  const lines = markdown.split('\n')
  if ((lines[0] ?? '').trim() !== '---') return {}
  const fields: Record<string, FrontmatterField> = {}
  let i = 1
  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (line.trim() === '---') return fields
    const match = /^([A-Za-z][A-Za-z0-9_-]*):(.*)$/.exec(line)
    if (match === null) {
      i++
      continue // nested or malformed YAML — not a scalar
    }
    const key = (match[1] ?? '').toLowerCase()
    const rest = (match[2] ?? '').trim()
    if (key === 'tags') {
      const inline = parseFlowTags(rest)
      if (inline !== null) {
        if (inline.length > 0) fields.tags = { value: inline.join(','), line: i + 1 }
        i++
        continue
      }
      // Bare `tags:` — the block-list form: `- item` lines until the first
      // non-item line (or the closing separator).
      const items: string[] = []
      let j = i + 1
      while (j < lines.length) {
        const itemLine = (lines[j] ?? '').trim()
        if (itemLine === '---') break
        const item = /^-\s+(.+)$/.exec(itemLine)
        if (item === null) break
        const value = unquote((item[1] ?? '').trim())
        if (value !== '') items.push(value)
        j++
      }
      if (items.length > 0) {
        fields.tags = { value: items.join(','), line: i + 1 }
      }
      i = j
      continue
    }
    const value = unquote(rest)
    if (value !== '') fields[key] = { value, line: i + 1 }
    i++
  }
  return {} // unterminated frontmatter block — treat the file as having none
}

/**
 * Tags on the `tags:` line itself: `[]`/empty → null (block list follows),
 * `[a, b]` or `a, b` or bare `a` → the tag list.
 */
function parseFlowTags(rest: string): string[] | null {
  if (rest === '') return null
  let body = rest
  if (body.startsWith('[') && body.endsWith(']')) body = body.slice(1, -1)
  return body
    .split(',')
    .map((tag) => unquote(tag.trim()))
    .filter((tag) => tag !== '')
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
