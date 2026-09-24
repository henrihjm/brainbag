import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ConflictBanner } from './ConflictBanner'

const EVENT = { kind: 'modified' as const, path: 'meetings/standup.md', at: 1758700000 }

describe('ConflictBanner', () => {
  it('names the path and the watch event, and offers exactly two outs', () => {
    render(
      <ConflictBanner
        event={EVENT}
        onReload={() => undefined}
        onOverwrite={() => undefined}
      />,
    )

    const banner = screen.getByRole('alert')
    expect(banner).toHaveTextContent('meetings/standup.md')
    expect(banner).toHaveTextContent('modified outside the editor')
    expect(banner).toHaveTextContent('via watch event')

    expect(screen.getByRole('button', { name: 'Reload' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Overwrite' })).toBeVisible()
  })

  it('reports deletions without pretending the note was merely modified', () => {
    render(
      <ConflictBanner
        event={{ kind: 'deleted', path: 'meetings/standup.md', at: 1758700000 }}
        onReload={() => undefined}
        onOverwrite={() => undefined}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('deleted outside the editor')
  })

  it('invokes the matching choice once', async () => {
    const user = userEvent.setup()
    const onReload = vi.fn()
    const onOverwrite = vi.fn()
    render(<ConflictBanner event={EVENT} onReload={onReload} onOverwrite={onOverwrite} />)

    await user.click(screen.getByRole('button', { name: 'Reload' }))

    expect(onReload).toHaveBeenCalledOnce()
    expect(onOverwrite).not.toHaveBeenCalled()
  })
})
