import { describe, expect, it } from 'vitest'
import { formatTimestamp } from './time'

describe('formatTimestamp', () => {
  it('formats ISO timestamps as fixed UTC', () => {
    expect(formatTimestamp('2026-09-24T14:03:00.000Z')).toBe('2026-09-24 14:03 UTC')
  })

  it('passes unparseable input through rather than lying', () => {
    expect(formatTimestamp('not-a-date')).toBe('not-a-date')
  })
})
