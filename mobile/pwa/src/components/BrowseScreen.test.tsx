import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { BrowseScreen } from './BrowseScreen'
import type { NoteSummary } from '../vault/types'

function makeNote(overrides: Partial<NoteSummary> = {}): NoteSummary {
  return {
    path: 'captures/a-note.md',
    title: 'A note',
    modified: '2026-09-24T10:00:00.000Z',
    ...overrides,
  }
}

describe('BrowseScreen', () => {
  it('shows a loading state', () => {
    render(<BrowseScreen notes={[]} loading={true} error={null} onOpen={vi.fn()} onRetry={vi.fn()} />)
    expect(screen.getByText('Loading notes…')).toBeInTheDocument()
  })

  it('shows an empty state for a fresh vault', () => {
    render(<BrowseScreen notes={[]} loading={false} error={null} onOpen={vi.fn()} onRetry={vi.fn()} />)
    expect(screen.getByText('No notes yet. Captured notes appear here.')).toBeInTheDocument()
  })

  it('renders the list in the order given — newest first per the client', () => {
    render(
      <BrowseScreen
        notes={[
          makeNote({ path: 'captures/new.md', title: 'Newer note', modified: '2026-09-24T12:00:00.000Z' }),
          makeNote({ path: 'captures/old.md', title: 'Older note', modified: '2026-09-23T08:00:00.000Z' }),
        ]}
        loading={false}
        error={null}
        onOpen={vi.fn()}
        onRetry={vi.fn()}
      />,
    )
    const titles = screen.getAllByRole('button').map((button) => button.textContent)
    expect(titles.some((text) => text?.startsWith('Newer note'))).toBe(true)
    expect(titles.indexOf(titles.find((t) => t?.includes('Newer note')) ?? '')).toBeLessThan(
      titles.indexOf(titles.find((t) => t?.includes('Older note')) ?? ''),
    )
  })

  it('shows path and modified time with each note', () => {
    render(
      <BrowseScreen
        notes={[makeNote()]}
        loading={false}
        error={null}
        onOpen={vi.fn()}
        onRetry={vi.fn()}
      />,
    )
    expect(screen.getByText(/captures\/a-note\.md · 2026-09-24 10:00 UTC/)).toBeInTheDocument()
  })

  it('opens the reader for the tapped note', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(
      <BrowseScreen
        notes={[makeNote()]}
        loading={false}
        error={null}
        onOpen={onOpen}
        onRetry={vi.fn()}
      />,
    )
    await user.click(screen.getByRole('button', { name: /A note/ }))
    expect(onOpen).toHaveBeenCalledWith('captures/a-note.md')
  })

  it('shows an error state with retry', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <BrowseScreen notes={[]} loading={false} error="Vault server unreachable" onOpen={vi.fn()} onRetry={onRetry} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Vault server unreachable')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
