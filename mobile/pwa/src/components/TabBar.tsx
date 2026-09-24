export type Tab = 'capture' | 'browse'

interface TabBarProps {
  active: Tab
  onNavigate: (tab: Tab) => void
}

/** Bottom navigation. Reader is a detail view over Browse, not a tab. */
export function TabBar({ active, onNavigate }: TabBarProps) {
  return (
    <nav className="tab-bar" aria-label="Screens">
      <button
        type="button"
        className={active === 'capture' ? 'tab active' : 'tab'}
        aria-current={active === 'capture' ? 'page' : undefined}
        onClick={() => onNavigate('capture')}
      >
        Capture
      </button>
      <button
        type="button"
        className={active === 'browse' ? 'tab active' : 'tab'}
        aria-current={active === 'browse' ? 'page' : undefined}
        onClick={() => onNavigate('browse')}
      >
        Browse
      </button>
    </nav>
  )
}
