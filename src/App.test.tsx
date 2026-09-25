import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from './App'
import { MockVaultClient } from './vault/MockVaultClient'
import { VaultError, type Note, type VaultStatus } from './vault/types'
import type { VaultClient } from './vault/VaultClient'

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    path: 'meetings/standup.md',
    title: 'Standup',
    tags: ['work'],
    body: '# Standup\n\nNotes from today.',
    updatedAt: 1758700000,
    ...overrides,
  }
}

class FailingVaultClient implements VaultClient {
  vaultStatus(): Promise<VaultStatus> {
    return Promise.reject(new VaultError('unreachable', 'dev server down'))
  }
  pickVault(): Promise<VaultStatus> {
    return Promise.reject(new Error('unused'))
  }
  listNotes(): Promise<Note[]> {
    return Promise.reject(new Error('unused'))
  }
  readNote(): Promise<Note> {
    return Promise.reject(new Error('unused'))
  }
  writeNote(): Promise<Note> {
    return Promise.reject(new Error('unused'))
  }
  deleteNote(): Promise<void> {
    return Promise.reject(new Error('unused'))
  }
  search(): Promise<never[]> {
    return Promise.reject(new Error('unused'))
  }
  detectMcpClients(): Promise<never[]> {
    return Promise.reject(new Error('unused'))
  }
  onVaultChanged(): () => void {
    return () => undefined
  }
}

class FailingListClient extends MockVaultClient {
  listNotes(): Promise<Note[]> {
    return Promise.reject(new VaultError('io', 'disk boom'))
  }
}

describe('App — no vault', () => {
  it('offers the picker with the basic-memory suggestion and reaches the shell after picking', async () => {
    const user = userEvent.setup()
    const client = new MockVaultClient([], null)
    render(<App client={client} />)

    const picker = await screen.findByRole('main', { name: 'Choose a vault' })
    expect(picker).toHaveTextContent('Your knowledge layer, on this Mac.')
    expect(
      screen.getByRole('button', { name: 'Use /Users/henri/basic-memory' }),
    ).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Use /Users/henri/basic-memory' }))

    expect(await screen.findByRole('navigation', { name: 'Notes sidebar' })).toBeVisible()
    expect(screen.getByText(/This vault has no notes yet/)).toBeVisible()
    expect(screen.getByRole('region', { name: 'Editor' })).toBeVisible()
    expect(screen.getByRole('complementary', { name: 'MCP and activity' })).toBeVisible()
  })

  it('surfaces a failed pick instead of swapping panes silently', async () => {
    const user = userEvent.setup()
    const client = new MockVaultClient([], null)
    render(<App client={client} />)

    await user.type(
      await screen.findByRole('textbox', { name: 'Vault folder path' }),
      'not-a-folder',
    )
    await user.click(screen.getByRole('button', { name: 'Use this folder' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Not a folder: not-a-folder')
    expect(screen.getByRole('main', { name: 'Choose a vault' })).toBeVisible()
  })
})

describe('App — ready', () => {
  const client = new MockVaultClient([
    makeNote(),
    makeNote({
      path: 'ideas/vault-design.md',
      title: 'Vault design',
      tags: ['design', 'memory'],
      body: 'Sketch of the three-pane shell.',
      updatedAt: 1758600000,
    }),
  ])

  it('renders notes, folders, and tag chips, and shows the selected note in the editor pane', async () => {
    const user = userEvent.setup()
    render(<App client={client} />)

    expect(await screen.findByRole('button', { name: /Standup/ })).toBeVisible()
    expect(screen.getByRole('button', { name: /Vault design/ })).toBeVisible()
    expect(screen.getByRole('button', { name: 'meetings' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'ideas' })).toBeVisible()
    expect(screen.getByRole('button', { name: '#design' })).toBeVisible()
    expect(screen.getByRole('button', { name: '#memory' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: /Standup/ }))

    const editor = screen.getByRole('region', { name: 'Editor' })
    expect(editor).toHaveTextContent('Standup')
    expect(editor).toHaveTextContent('Notes from today.')
  })

  it('filters the note list from the search box', async () => {
    const user = userEvent.setup()
    render(<App client={client} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.type(screen.getByRole('searchbox', { name: 'Search notes' }), 'standup')

    expect(screen.getByRole('button', { name: /Standup/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Vault design/ })).toBeNull()
  })

  it('names the error when notes cannot be loaded', async () => {
    render(<App client={new FailingListClient([makeNote()])} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('disk boom')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})

describe('App — built-in guide', () => {
  it('opens from the picker before a vault is chosen and closes with Escape', async () => {
    const user = userEvent.setup()
    render(<App client={new MockVaultClient([], null)} />)

    await user.click(await screen.findByRole('button', { name: 'New here? How PT works' }))

    const dialog = screen.getByRole('dialog', { name: 'How to use PT' })
    expect(dialog).toHaveTextContent('1. Pick your vault')
    expect(dialog).toHaveTextContent('uvx --prerelease=allow basic-memory mcp')
    expect(screen.getByRole('button', { name: 'Close guide' })).toHaveFocus()

    await user.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('main', { name: 'Choose a vault' })).toBeVisible()
  })

  it('opens from the sidebar in the ready shell and closes from the close button', async () => {
    const user = userEvent.setup()
    render(<App client={new MockVaultClient([makeNote()])} />)

    await screen.findByRole('button', { name: /Standup/ })
    await user.click(screen.getByRole('button', { name: 'How to use' }))

    expect(screen.getByRole('dialog', { name: 'How to use PT' })).toHaveTextContent(
      'Recall it anywhere',
    )

    await user.click(screen.getByRole('button', { name: 'Close guide' }))

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers the guide from the empty vault state and re-lists notes on Refresh', async () => {
    const user = userEvent.setup()
    const client = new MockVaultClient([])
    render(<App client={client} />)

    await screen.findByText(/This vault has no notes yet/)
    await client.writeNote('later.md', { tags: [], body: '# Later\n\nWritten by a tool.' })
    await user.click(screen.getByRole('button', { name: 'Refresh' }))

    expect(await screen.findByRole('button', { name: /later\.md/ })).toBeVisible()
    expect(screen.queryByText(/This vault has no notes yet/)).toBeNull()
  })
})

describe('App — broken vault connection', () => {
  it('shows a named error screen with a retry', async () => {
    render(<App client={new FailingVaultClient()} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('dev server down')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible()
  })
})
