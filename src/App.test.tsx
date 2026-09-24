import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args?: { name?: string }) =>
    cmd === 'greet' ? `Hello, ${args?.name}! You've been greeted from Rust.` : '',
  ),
}))

import App from './App'

describe('App', () => {
  it('renders the PT title', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('PT')
  })

  it('round-trips a greet through the IPC seam', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.type(screen.getByPlaceholderText('Enter a name...'), 'Henri')
    await user.click(screen.getByRole('button', { name: 'Greet' }))
    expect(await screen.findByRole('status')).toHaveTextContent(
      "Hello, Henri! You've been greeted from Rust.",
    )
  })
})
