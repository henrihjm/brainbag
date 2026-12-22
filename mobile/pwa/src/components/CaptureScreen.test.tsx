import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CaptureScreen } from './CaptureScreen'
import type { CaptureDraft } from '../vault/types'

describe('CaptureScreen', () => {
  it('renders the title field, note body, and submit button', () => {
    render(<CaptureScreen onCapture={vi.fn()} />)
    expect(screen.getByLabelText('Title')).toBeInTheDocument()
    expect(screen.getByLabelText('Note')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Capture' })).toBeInTheDocument()
  })

  it('disables submit while the note body is empty', () => {
    render(<CaptureScreen onCapture={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Capture' })).toBeDisabled()
  })

  it('falls back to the body first line when no title is typed', async () => {
    const user = userEvent.setup()
    const onCapture = vi.fn().mockResolvedValue(undefined)
    render(<CaptureScreen onCapture={onCapture} />)
    await user.type(screen.getByLabelText('Note'), 'Focus modes drain attention\nDetails here.')
    await user.click(screen.getByRole('button', { name: 'Capture' }))
    expect(onCapture).toHaveBeenCalledTimes(1)
    const draft: CaptureDraft = onCapture.mock.calls[0][0]
    expect(draft.title).toBe('Focus modes drain attention')
    expect(draft.text).toBe('Focus modes drain attention\nDetails here.')
    expect(draft.folder).toBe('captures')
    expect(draft.id).toEqual(expect.any(String))
    expect(draft.id.length).toBeGreaterThan(0)
  })

  it('uses the typed title when one is given', async () => {
    const user = userEvent.setup()
    const onCapture = vi.fn().mockResolvedValue(undefined)
    render(<CaptureScreen onCapture={onCapture} />)
    await user.type(screen.getByLabelText('Title'), 'My title')
    await user.type(screen.getByLabelText('Note'), 'Body text.')
    await user.click(screen.getByRole('button', { name: 'Capture' }))
    expect(onCapture.mock.calls[0][0].title).toBe('My title')
  })

  it('clears the form after a successful capture', async () => {
    const user = userEvent.setup()
    const onCapture = vi.fn().mockResolvedValue(undefined)
    render(<CaptureScreen onCapture={onCapture} />)
    await user.type(screen.getByLabelText('Title'), 'My title')
    await user.type(screen.getByLabelText('Note'), 'Body text.')
    await user.click(screen.getByRole('button', { name: 'Capture' }))
    expect(await screen.findByLabelText('Title')).toHaveValue('')
    expect(screen.getByLabelText('Note')).toHaveValue('')
  })

  it('keeps the text and shows an error when the capture fails', async () => {
    const user = userEvent.setup()
    const onCapture = vi.fn().mockRejectedValue(new Error('offline'))
    render(<CaptureScreen onCapture={onCapture} />)
    await user.type(screen.getByLabelText('Note'), 'Body text that must survive.')
    await user.click(screen.getByRole('button', { name: 'Capture' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Capture failed — the note was not saved. Try again.',
    )
    expect(screen.getByLabelText('Note')).toHaveValue('Body text that must survive.')
  })
})
