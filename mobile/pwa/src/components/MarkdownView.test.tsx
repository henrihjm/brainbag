import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownView } from './MarkdownView'

describe('MarkdownView', () => {
  it('renders headings, paragraphs, lists, and code blocks', () => {
    render(<MarkdownView markdown={'## Heading\n\nA paragraph.\n\n- one\n- two\n\n```\ncode line\n```'} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Heading' })).toBeInTheDocument()
    expect(screen.getByText('A paragraph.')).toBeInTheDocument()
    expect(screen.getByText('one')).toBeInTheDocument()
    expect(screen.getByText('two')).toBeInTheDocument()
    expect(screen.getByText('code line')).toBeInTheDocument()
  })

  it('preserves wikilinks as visible text, brackets intact', () => {
    render(<MarkdownView markdown={'Related: [[Attention as a budget]] for more.'} />)
    expect(screen.getByText('[[Attention as a budget]]')).toBeInTheDocument()
  })
})
