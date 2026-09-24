import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ReaderScreen } from './ReaderScreen'
import { MockVaultClient } from '../vault/MockVaultClient'
import { VaultError, type NoteContent } from '../vault/types'
import type { VaultClient } from '../vault/VaultClient'

function makeNote(overrides: Partial<NoteContent> = {}): NoteContent {
  return {
    path: 'captures/focus-modes.md',
    title: 'Focus modes drain attention',
    markdown: 'Firing focus mode during deep work costs more than it saves.\n\nRelated: [[Attention as a budget]]',
    modified: '2026-09-24T10:00:00.000Z',
    ...overrides,
  }
}

describe('ReaderScreen', () => {
  it('renders the note title, metadata, and markdown with visible wikilinks', async () => {
    const client = new MockVaultClient([makeNote()])
    render(<ReaderScreen client={client} path="captures/focus-modes.md" onBack={vi.fn()} />)
    expect(
      await screen.findByRole('heading', { name: 'Focus modes drain attention' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Firing focus mode during deep work costs more than it saves.')).toBeInTheDocument()
    expect(screen.getByText('[[Attention as a budget]]')).toBeInTheDocument()
    expect(screen.getByText(/captures\/focus-modes\.md · 2026-09-24 10:00 UTC/)).toBeInTheDocument()
  })

  it('rejects honestly with a back path when the note is missing', async () => {
    const client = new MockVaultClient([])
    const onBack = vi.fn()
    render(<ReaderScreen client={client} path="captures/ghost.md" onBack={onBack} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Note not found: captures/ghost.md')
    await userEvent.click(screen.getByRole('button', { name: 'Back to Browse' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('reloads when the path changes', async () => {
    const client = new MockVaultClient([
      makeNote(),
      makeNote({ path: 'captures/other.md', title: 'Other note', markdown: 'Other body.' }),
    ])
    const { rerender } = render(<ReaderScreen client={client} path="captures/focus-modes.md" onBack={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Focus modes drain attention' })).toBeInTheDocument()
    rerender(<ReaderScreen client={client} path="captures/other.md" onBack={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Other note' })).toBeInTheDocument()
  })

  it('goes back from a loaded note', async () => {
    const client: VaultClient = new MockVaultClient([makeNote()])
    const onBack = vi.fn()
    render(<ReaderScreen client={client} path="captures/focus-modes.md" onBack={onBack} />)
    await screen.findByRole('heading', { name: 'Focus modes drain attention' })
    await userEvent.click(screen.getByRole('button', { name: '← Browse' }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('rejects with the client error for unreachable clients', async () => {
    const client = new MockVaultClient([])
    vi.spyOn(client, 'readNote').mockRejectedValue(new VaultError('unreachable', 'server down'))
    render(<ReaderScreen client={client} path="captures/focus-modes.md" onBack={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('server down')
  })
})
