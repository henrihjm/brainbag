import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { QueueBadge } from './QueueBadge'

describe('QueueBadge', () => {
  it('stays invisible when the queue is empty', () => {
    render(<QueueBadge count={0} />)
    expect(screen.queryByText(/queued/)).not.toBeInTheDocument()
  })

  it('shows the pending count as "N queued"', () => {
    render(<QueueBadge count={2} />)
    expect(screen.getByText('2 queued')).toBeInTheDocument()
    expect(screen.getByTitle('Captured to your vault — queued until the Mac is reachable')).toBeInTheDocument()
  })
})
