import type { ReactNode } from 'react'
import { parseInline, parseMarkdown } from '../lib/markdown'

interface MarkdownViewProps {
  markdown: string
}

/**
 * Reader-body renderer. Wikilinks stay visible text (spec: the vault's graph
 * is resolved by basic-memory, not the client) — styled, never anchors, never
 * stripped of their brackets.
 */
export function MarkdownView({ markdown }: MarkdownViewProps) {
  return (
    <div className="markdown">
      {parseMarkdown(markdown).map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            // Level comes from #{1,6} in the parser — clamped by construction.
            const HeadingTag = `h${Math.min(6, Math.max(1, block.level))}` as
              | 'h1'
              | 'h2'
              | 'h3'
              | 'h4'
              | 'h5'
              | 'h6'
            return (
              <HeadingTag key={index} className="md-heading">
                {renderInline(block.text)}
              </HeadingTag>
            )
          }
          case 'paragraph':
            return <p key={index}>{renderInline(block.text)}</p>
          case 'list':
            return (
              <ul key={index}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ul>
            )
          case 'code':
            return (
              <pre key={index}>
                <code>{block.text}</code>
              </pre>
            )
        }
      })}
    </div>
  )
}

function renderInline(text: string): ReactNode[] {
  return parseInline(text).map((segment, index) =>
    segment.kind === 'wikilink' ? (
      <span key={index} className="wikilink">
        {segment.text}
      </span>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  )
}
