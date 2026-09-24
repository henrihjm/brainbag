interface QueueBadgeProps {
  count: number
}

/**
 * Offline capture queue indicator. Zero stays invisible — an empty queue is
 * not news. The tooltip keeps the spec's honest language: captures are queued
 * on-device, never "synced".
 */
export function QueueBadge({ count }: QueueBadgeProps) {
  if (count <= 0) {
    return null
  }
  return (
    <span
      className="queue-badge"
      role="status"
      title="Captured to your vault — queued until the Mac is reachable"
    >
      {count} queued
    </span>
  )
}
