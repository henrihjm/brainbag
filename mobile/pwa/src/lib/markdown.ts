// Minimal block-level Markdown parsing for the Reader screen — a pure module
// so the parsing rules are testable without a DOM. The spec keeps
// [[wikilinks]] as visible text: they are the vault's graph surface, resolved
// by basic-memory, not links for the client to follow. Richer inline rendering
// (bold, italics) waits until real content needs it.

export type MarkdownBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'code'; text: string }

export function parseMarkdown(markdown: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = []
  const lines = markdown.split('\n')
  let paragraph: string[] = []
  let listItems: string[] | null = null
  let codeLines: string[] | null = null

  const flushParagraph = (): void => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
      paragraph = []
    }
  }
  const flushList = (): void => {
    if (listItems !== null && listItems.length > 0) {
      blocks.push({ kind: 'list', items: listItems })
    }
    listItems = null
  }

  for (const line of lines) {
    if (codeLines !== null) {
      if (line.trimEnd() === '```') {
        blocks.push({ kind: 'code', text: codeLines.join('\n') })
        codeLines = null
      } else {
        codeLines.push(line)
      }
      continue
    }
    const trimmed = line.trim()
    if (trimmed.startsWith('```')) {
      flushParagraph()
      flushList()
      codeLines = []
      continue
    }
    if (trimmed === '') {
      flushParagraph()
      flushList()
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed)
    if (heading !== null) {
      flushParagraph()
      flushList()
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2] })
      continue
    }
    if (trimmed.startsWith('- ')) {
      flushParagraph()
      if (listItems === null) listItems = []
      listItems.push(trimmed.slice(2))
      continue
    }
    flushList()
    paragraph.push(trimmed)
  }
  flushParagraph()
  flushList()
  if (codeLines !== null) {
    blocks.push({ kind: 'code', text: codeLines.join('\n') })
  }
  return blocks
}

export type InlineSegment =
  | { kind: 'text'; text: string }
  | { kind: 'wikilink'; text: string }

/**
 * Split inline text into plain runs and [[wikilinks]]. The wikilink segment
 * keeps its brackets — the Reader preserves the syntax as visible text.
 */
export function parseInline(text: string): InlineSegment[] {
  const segments: InlineSegment[] = []
  let last = 0
  for (const match of text.matchAll(WIKILINK_PATTERN)) {
    const start = match.index ?? 0
    if (start > last) {
      segments.push({ kind: 'text', text: text.slice(last, start) })
    }
    segments.push({ kind: 'wikilink', text: match[0] })
    last = start + match[0].length
  }
  if (last < text.length) {
    segments.push({ kind: 'text', text: text.slice(last) })
  }
  return segments
}

const WIKILINK_PATTERN = /\[\[[^\]]+\]\]/g
