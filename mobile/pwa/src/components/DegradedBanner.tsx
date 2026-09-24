interface DegradedBannerProps {
  visible: boolean
}

/**
 * Degraded state banner (spec §Capture flow: MCP child down, capture/browse
 * still work). Searchability is the watcher's schedule, not ours — the banner
 * says what still works instead of promising when search returns.
 */
export function DegradedBanner({ visible }: DegradedBannerProps) {
  if (!visible) {
    return null
  }
  return (
    <div className="degraded-banner" role="status">
      Search unavailable — capture still works.
    </div>
  )
}
