import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DegradedBanner } from './DegradedBanner'

describe('DegradedBanner', () => {
  it('stays invisible while search is available', () => {
    render(<DegradedBanner visible={false} />)
    expect(screen.queryByText(/Search unavailable/)).not.toBeInTheDocument()
  })

  it('tells the user what still works instead of promising search', () => {
    render(<DegradedBanner visible={true} />)
    expect(screen.getByText('Search unavailable — capture still works.')).toBeInTheDocument()
  })
})
