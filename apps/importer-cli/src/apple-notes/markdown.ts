/**
 * Apple Notes -> Markdown rendering: turn the note's text + attribute runs
 * into a bm-compatible Markdown body, and assemble the full note file
 * (frontmatter + H1 title + body) the native executor writes.
 *
 * Rendering keeps the documented subset of Apple's formatting (notesutils
 * notes.md §Notes): title/heading/monospaced paragraphs, dot/dash/numbered
 * lists, checklists, block quotes, bold/italic/strikethrough, links, and
 * attachments (as inline placeholders — binary copying is a v1 non-goal).
 */

import { ParagraphStyle, type AppleAttachment, type AppleNoteBody } from './proto.js'

interface BodySegment {
  text: string
  fontHints: number
  strikethrough: boolean
  link: string | null
  attachment: AppleAttachment | null
}

interface BodyParagraph {
  style: number | null
  indent: number
  todoDone: boolean | null
  blockQuote: boolean
  segments: BodySegment[]
}

/**
 * Split the note text into paragraphs using the attribute runs. Runs partition
 * note_text (their lengths sum to its length, per the documented format), but
 * trailing text beyond the runs is kept as a plain paragraph so nothing is
 * silently dropped.
 */
export function splitParagraphs(body: AppleNoteBody): BodyParagraph[] {
  const paragraphs: BodyParagraph[] = []
  let current: BodyParagraph | null = null
  let offset = 0

  const append = (runText: string, run: AppleRunSlice): void => {
    if (runText.length === 0) return
    if (current === null) {
      current = {
        style: run.style,
        indent: run.indent,
        todoDone: run.todoDone,
        blockQuote: run.blockQuote,
        segments: [],
      }
      paragraphs.push(current)
    }
    current.segments.push({
      text: runText,
      fontHints: run.fontHints,
      strikethrough: run.strikethrough,
      link: run.link,
      attachment: run.attachment,
    })
  }

  for (const run of body.runs) {
    const slice = body.text.slice(offset, offset + run.length)
    offset += run.length
    for (const fragment of slice.match(/\n|[^\n]+/g) ?? []) {
      if (fragment === '\n') {
        current = null // a newline closes the paragraph
      } else {
        append(fragment, run)
      }
    }
  }
  if (offset < body.text.length) {
    append(body.text.slice(offset), plainRun())
  }
  return paragraphs
}

interface AppleRunSlice {
  style: number | null
  indent: number
  todoDone: boolean | null
  blockQuote: boolean
  fontHints: number
  strikethrough: boolean
  link: string | null
  attachment: AppleAttachment | null
}

function plainRun(): AppleRunSlice {
  return {
    style: null,
    indent: 0,
    todoDone: null,
    blockQuote: false,
    fontHints: 0,
    strikethrough: false,
    link: null,
    attachment: null,
  }
}

function paragraphText(paragraph: BodyParagraph): string {
  let out = ''
  for (const segment of paragraph.segments) {
    out += renderSegment(segment)
  }
  return out.trim()
}

function renderSegment(segment: BodySegment): string {
  const raw =
    segment.attachment !== null
      ? `[attachment: ${segment.attachment.uti ?? segment.attachment.identifier}]`
      : segment.text
  // Apple runs routinely carry the separator whitespace inside a styled run
  // (`the spec `), so keep it outside the markdown markers — `**bold** `
  // renders as emphasis followed by a plain space; `**bold **` does not.
  const parts = raw.match(/^(\s*)(.*?)(\s*)$/s)
  const lead = parts?.[1] ?? ''
  const core = parts?.[2] ?? ''
  const trail = parts?.[3] ?? ''
  if (core === '') return raw
  const inner = segment.link !== null ? `[${core}](${segment.link})` : core
  let styled = inner
  const bold = (segment.fontHints & 1) !== 0
  const italic = (segment.fontHints & 2) !== 0
  if (bold && italic) styled = `***${styled}***`
  else if (bold) styled = `**${styled}**`
  else if (italic) styled = `*${styled}*`
  if (segment.strikethrough) styled = `~~${styled}~~`
  return lead + styled + trail
}

/**
 * Render the note body to Markdown. `title` is the note's H1 (rendered by the
 * caller from the note metadata); the first paragraph is dropped when it
 * repeats the title, which is Apple's default first line.
 */
export function renderBody(body: AppleNoteBody, title: string): string {
  const paragraphs = splitParagraphs(body)
  const first = paragraphs[0]
  if (first !== undefined && paragraphText(first) === title.trim()) paragraphs.shift()

  // Blocks are paragraph groups separated by blank lines; consecutive list
  // items share one block (tight list), and consecutive monospaced paragraphs
  // share one fenced block.
  const blocks: string[] = []
  const numberCounters = new Map<number, number>()
  let lastWasListItem = false
  let fenceOpen = false

  const appendToFence = (line: string): void => {
    const fence = blocks[blocks.length - 1]
    if (fence === undefined) throw new Error('impossible: fence block missing')
    blocks[blocks.length - 1] = fence === '' ? line : fence + '\n' + line
  }

  for (const paragraph of paragraphs) {
    const text = paragraphText(paragraph)
    const isMono = paragraph.style === ParagraphStyle.MONOSPACED
    const isListItem =
      paragraph.style !== null &&
      paragraph.style >= ParagraphStyle.DOT_ITEM &&
      paragraph.style <= ParagraphStyle.TODO_ITEM

    if (isMono && !fenceOpen) {
      blocks.push('```text')
      fenceOpen = true
      lastWasListItem = false
    } else if (!isMono && fenceOpen) {
      blocks[blocks.length - 1] += '\n```'
      fenceOpen = false
    }

    if (text.length === 0) {
      // Inside a fence a blank line is content; outside, blank lines only
      // separate paragraphs and consecutive ones collapse away.
      if (fenceOpen) appendToFence('')
      continue
    }

    if (!isListItem) numberCounters.clear()
    const indentPrefix = '  '.repeat(Math.max(0, paragraph.indent))
    const quotePrefix = paragraph.blockQuote ? '> ' : ''

    let line: string
    if (isListItem && paragraph.style === ParagraphStyle.TODO_ITEM) {
      const checked = paragraph.todoDone === true
      line = `${indentPrefix}${quotePrefix}- [${checked ? 'x' : ' '}] ${text}`
    } else if (isListItem && paragraph.style === ParagraphStyle.NUMBERED_ITEM) {
      const next = (numberCounters.get(paragraph.indent) ?? 0) + 1
      numberCounters.set(paragraph.indent, next)
      line = `${indentPrefix}${quotePrefix}${next}. ${text}`
    } else if (isListItem) {
      line = `${indentPrefix}${quotePrefix}- ${text}`
    } else if (paragraph.style === ParagraphStyle.TITLE) {
      line = `${quotePrefix}# ${text}`
    } else if (paragraph.style === ParagraphStyle.HEADING) {
      line = `${quotePrefix}## ${text}`
    } else {
      line = `${quotePrefix}${text}`
    }

    if (fenceOpen) {
      appendToFence(line)
    } else if (isListItem && lastWasListItem) {
      blocks[blocks.length - 1] += '\n' + line
    } else {
      blocks.push(line)
    }
    lastWasListItem = isListItem
  }
  if (fenceOpen) blocks[blocks.length - 1] += '\n```'

  return blocks.join('\n\n')
}

/** Collapse whitespace and strip filesystem-hostile characters from a title. */
export function sanitizeNoteFilename(title: string): string {
  const cleaned = title
    .replace(/[\\/:#^|%<>["]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length === 0) return 'Untitled'
  return cleaned.length > 128 ? cleaned.slice(0, 128).trim() : cleaned
}

export interface AppleNoteTimestamps {
  created: Date | null
  modified: Date | null
}

function formatTimestamp(date: Date): string {
  // UTC keeps fixture expectations deterministic across runner timezones.
  const pad = (n: number): string => String(n).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  )
}

/** Assemble the full note file: frontmatter, H1 title, rendered body. */
export function noteToMarkdown(title: string, body: string | null, timestamps: AppleNoteTimestamps): string {
  const lines = [
    '---',
    `title: ${yamlString(title)}`,
    'type: note',
    'tags:',
    '- apple-notes',
  ]
  if (timestamps.created !== null) lines.push(`created: '${formatTimestamp(timestamps.created)}'`)
  if (timestamps.modified !== null) lines.push(`modified: '${formatTimestamp(timestamps.modified)}'`)
  lines.push('---', '', `# ${title}`)
  if (body !== null && body.length > 0) lines.push('', body)
  return lines.join('\n') + '\n'
}

/** Single-quoted YAML scalar; quotes doubled per YAML escaping rules. */
function yamlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}
