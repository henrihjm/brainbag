import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { seedNotes } from './devMockVault'
import { MockVaultClient } from './vault/MockVaultClient'

declare global {
  interface Window {
    /** Dev-only: the mock client behind `?mock=1`, for simulating vault writes. */
    __ptMock?: MockVaultClient
  }
}

// Dev-only dogfood mode: `npm run dev` + `?mock=1` runs the whole UI against
// the in-memory client (the dev server is read-only), with `window.__ptMock`
// exposing the client so browser tooling can emit vault-changed events.
const mockParam = import.meta.env.DEV && new URLSearchParams(window.location.search).has('mock')
const mockClient = mockParam ? new MockVaultClient(seedNotes()) : null
if (mockClient !== null) {
  window.__ptMock = mockClient
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {mockClient !== null ? <App client={mockClient} /> : <App />}
  </StrictMode>,
)
