import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MarkdownEditor } from './MarkdownEditor'

describe('MarkdownEditor', () => {
  it('renders the document text into the editor', () => {
    const { container } = render(<MarkdownEditor value="# Standup" onChange={() => undefined} />)
    expect(container.querySelector('.cm-content')).toHaveTextContent('# Standup')
  })

  it('reports edits with the full document text', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    // Empty document: jsdom places the caret at the start on focus, so typing
    // into a pre-filled doc would insert before the existing text.
    const { container } = render(<MarkdownEditor value="" onChange={onChange} />)

    const content = container.querySelector<HTMLElement>('.cm-content')
    if (content === null) {
      throw new Error('CodeMirror content element missing')
    }
    content.focus()
    await user.type(content, 'hello there')

    expect(onChange).toHaveBeenLastCalledWith('hello there')
  })

  it('applies external value changes to the document (reload/conflict flows)', () => {
    const onChange = vi.fn()
    const { rerender, container } = render(<MarkdownEditor value="one" onChange={onChange} />)
    rerender(<MarkdownEditor value="two" onChange={onChange} />)

    expect(container.querySelector('.cm-content')).toHaveTextContent('two')
  })

  it('does not report a change when the parent value matches the document', () => {
    const onChange = vi.fn()
    const { rerender } = render(<MarkdownEditor value="same" onChange={onChange} />)
    rerender(<MarkdownEditor value="same" onChange={onChange} />)

    expect(onChange).not.toHaveBeenCalled()
  })
})
