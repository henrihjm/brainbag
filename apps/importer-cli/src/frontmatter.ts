/**
 * Shared Markdown + frontmatter helpers for the native importers.
 *
 * bm notes are plain Markdown with YAML frontmatter (`title`, `type`, …);
 * these helpers resolve source titles and build/inspect frontmatter without a
 * YAML dependency — importers only ever emit the small scalar/list subset of
 * YAML that bm itself writes.
 */

/** True when the content opens with a frontmatter block delimiter. */
export function hasFrontmatter(content: string): boolean {
  return /^---\r?\n/.test(content)
}

/**
 * Title of the first H1 heading (`# Title`), skipping fenced code blocks.
 * Returns null when the content has no H1.
 */
export function titleFromH1(content: string): string | null {
  let inFence = false
  for (const line of content.split('\n')) {
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const match = /^#\s+(.+)$/.exec(line)
    if (match !== null) {
      const title = (match[1] ?? '').trim()
      if (title.length > 0) return title
    }
  }
  return null
}

/** First non-empty, trimmed line of a text block; null when there is none. */
export function firstNonEmptyLine(text: string): string | null {
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed.length > 0) return trimmed
  }
  return null
}

/** The text with its first non-empty line removed (used when that line became the title). */
export function dropFirstNonEmptyLine(text: string): string {
  const lines = text.split('\n')
  const index = lines.findIndex((line) => line.trim().length > 0)
  if (index < 0) return text
  return lines.filter((_, i) => i !== index).join('\n').trim()
}

/** Truncate a derived title to a filename-safe length (code-point aware). */
export function capTitle(title: string, max = 80): string {
  const chars = Array.from(title)
  return chars.length <= max ? title : chars.slice(0, max).join('').trim()
}

/** Render a string as a YAML double-quoted scalar, safe for any single-line value. */
export function yamlQuote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\t/g, '\\t')}"`
}

/**
 * Build a frontmatter block (`---\n…\n---\n\n`), bm-note style. Array values
 * render as YAML block lists and are omitted when empty; empty strings are
 * omitted too — a missing field beats a meaningless one.
 */
export function buildFrontmatter(fields: Array<[string, string | string[]]>): string {
  const lines = ['---']
  for (const [key, value] of fields) {
    if (Array.isArray(value)) {
      if (value.length === 0) continue
      lines.push(`${key}:`)
      for (const item of value) lines.push(`- ${yamlQuote(item)}`)
    } else if (value.length > 0) {
      lines.push(`${key}: ${yamlQuote(value)}`)
    }
  }
  lines.push('---', '')
  return `${lines.join('\n')}\n`
}

/**
 * Make one path segment filesystem-safe: strip control characters, replace
 * separator/reserved characters, and never return '', '.', or '..' — those
 * become 'untitled'. Applied per segment; zip entry names are untrusted input.
 */
export function sanitizeSegment(segment: string): string {
  const cleaned = segment
    // \p{Cc} = Unicode control chars (C0, DEL, and beyond) — stripped outright.
    .replace(/\p{Cc}/gu, '')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/[. ]+$/g, '')
    .trim()
  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') return 'untitled'
  return cleaned
}
