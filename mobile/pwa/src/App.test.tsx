import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from './App'
import { MockVaultClient } from './vault/MockVaultClient'
import { MockCaptureQueue } from './queue/MockCaptureQueue'
import { VaultError, type NoteContent, type VaultStatus } from './vault/types'
import type { VaultClient } from './vault/VaultClient'
import type { CaptureQueue } from './queue/CaptureQueue'
import type { QueuedCapture } from './queue/types'
import type { CaptureDraft } from './vault/types'

function makeNote(overrides: Partial<NoteContent> = {}): NoteContent {
  return {
    path: 'research/attention-budget.md',
    title: 'Attention as a budget',
    markdown: 'Spend it deliberately.\n\nRelated: [[Focus modes]]',
    modified: '2026-09-24T10:00:00.000Z',
    ...overrides,
  }
}

function queuedItem(id: string): QueuedCapture {
  const draft: CaptureDraft = { id, title: `Queued ${id}`, text: 'offline thought', folder: 'captures' }
  return { draft, queuedAt: 1 }
}

function failingVaultClient(): VaultClient {
  return {
    vaultStatus(): Promise<VaultStatus> {
      return Promise.reject(new VaultError('unreachable', 'dev server down'))
    },
    capture() {
      return Promise.reject(new Error('unused'))
    },
    listNotes() {
      return Promise.reject(new Error('unused'))
    },
    readNote() {
      return Promise.reject(new Error('unused'))
    },
    search() {
      return Promise.reject(new Error('unused'))
    },
  }
}

// The Capture tab and the form's submit button share the name "Capture" —
// form-scoped queries disambiguate.
function captureSubmit() {
  return within(screen.getByRole('form', { name: 'Capture' })).getByRole('button', {
    name: 'Capture',
  })
}

describe('App', () => {
  it('opens on the Capture screen by default', () => {
    render(<App client={new MockVaultClient([makeNote()])} />)
    expect(captureSubmit()).toBeDisabled() // no body yet
    expect(screen.getByLabelText('Note')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Browse' })).toBeInTheDocument()
  })

  it('shows a toast and clears the form after capturing', async () => {
    const user = userEvent.setup()
    render(<App client={new MockVaultClient()} />)
    await user.type(screen.getByLabelText('Title'), 'Focus modes drain attention')
    await user.type(screen.getByLabelText('Note'), 'Firing focus mode during deep work costs more than it saves.')
    await user.click(captureSubmit())
    expect(await screen.findByText('Captured')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('')
    expect(screen.getByLabelText('Note')).toHaveValue('')
  })

  it('lists the captured note in Browse after capture', async () => {
    const user = userEvent.setup()
    const client = new MockVaultClient()
    render(<App client={client} />)
    await user.type(screen.getByLabelText('Title'), 'Focus modes drain attention')
    await user.type(screen.getByLabelText('Note'), 'Firing focus mode during deep work costs more than it saves.')
    await user.click(captureSubmit())
    await user.click(screen.getByRole('button', { name: 'Browse' }))
    expect(await screen.findByText('Focus modes drain attention')).toBeInTheDocument()
  })

  it('browses seeded notes newest first and opens the reader', async () => {
    const user = userEvent.setup()
    const client = new MockVaultClient([
      makeNote({ path: 'research/older.md', title: 'Older note', modified: '2026-09-23T08:00:00.000Z' }),
      makeNote(),
    ])
    render(<App client={client} />)
    await user.click(screen.getByRole('button', { name: 'Browse' }))
    const newer = await screen.findByText('Attention as a budget')
    const older = screen.getByText('Older note')
    expect(newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Attention as a budget/ }))
    expect(await screen.findByRole('heading', { name: 'Attention as a budget' })).toBeInTheDocument()
    expect(screen.getByText('[[Focus modes]]')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '← Browse' }))
    expect(await screen.findByText('Older note')).toBeInTheDocument()
  })

  it('shows the queue badge for pending offline captures', async () => {
    const queue: CaptureQueue = new MockCaptureQueue([queuedItem('q1'), queuedItem('q2')])
    render(<App client={new MockVaultClient()} queue={queue} />)
    expect(await screen.findByText('2 queued')).toBeInTheDocument()
  })

  it('shows the degraded banner when search is unavailable, capture intact', async () => {
    const client = new MockVaultClient([makeNote()])
    client.setSearchAvailable(false)
    render(<App client={client} />)
    expect(await screen.findByText('Search unavailable — capture still works.')).toBeInTheDocument()
    expect(screen.getByLabelText('Note')).toBeInTheDocument()
  })

  it('surfaces a status error instead of failing silently', async () => {
    render(<App client={failingVaultClient()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent(/Can’t reach the vault server/)
  })

  it('shows no banner while the vault is healthy', () => {
    render(<App client={new MockVaultClient([makeNote()])} />)
    expect(screen.queryByText(/Search unavailable/)).not.toBeInTheDocument()
    expect(screen.queryByText(/queued/)).not.toBeInTheDocument()
  })
})
