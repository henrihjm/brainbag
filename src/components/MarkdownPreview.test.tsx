import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MarkdownPreview } from './MarkdownPreview'

describe('MarkdownPreview', () => {
  it('renders headings, lists, and emphasis', () => {
    render(<MarkdownPreview body={'# Title\n\n- one\n- two\n\n**bold**'} />)

    expect(screen.getByRole('heading', { level: 1, name: 'Title' })).toBeVisible()
    expect(screen.getByRole('list')).toBeVisible()
    expect(screen.getByRole('strong')).toBeVisible()
  })

  it('renders GFM tables (remark-gfm)', () => {
    render(<MarkdownPreview body={'| a | b |\n| - | - |\n| 1 | 2 |'} />)

    expect(screen.getByRole('table')).toBeVisible()
  })

  it('never renders raw HTML from the note body', () => {
    const { container } = render(
      <MarkdownPreview body={'<img src=x onerror=alert(1)>plain text'} />,
    )

    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('plain text')
  })
})
