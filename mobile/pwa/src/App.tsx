import { useEffect, useState } from 'react'
import { BrowseScreen } from './components/BrowseScreen'
import { CaptureScreen } from './components/CaptureScreen'
import { ReaderScreen } from './components/ReaderScreen'
import { TabBar, type Tab } from './components/TabBar'
import { Toast } from './components/Toast'
import { errorMessage } from './lib/errors'
import type { CaptureDraft, NotePath, NoteSummary } from './vault/types'
import { createVaultClient, type VaultClient } from './vault/VaultClient'
import './App.css'

interface AppProps {
  /** Injectable for tests and component development; defaults by convention. */
  client?: VaultClient
}

/**
 * Mobile shell: Capture (the default screen), Browse, and Reader as a detail
 * over Browse. Same seam discipline as the root app — components depend only
 * on the VaultClient interface, injected via props.
 *
 * Loading is derived, not stored: notes are "loading" while the loaded batch
 * belongs to an older request than the current one (root-app convention).
 */
export default function App({ client = createVaultClient() }: AppProps) {
  const [screen, setScreen] = useState<Tab>('capture')
  const [selectedPath, setSelectedPath] = useState<NotePath | null>(null)
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [notesError, setNotesError] = useState<string | null>(null)
  const [notesRequestId, setNotesRequestId] = useState(1)
  const [notesLoadedId, setNotesLoadedId] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  const notesLoading = notesRequestId !== notesLoadedId
  const readerOpen = screen === 'browse' && selectedPath !== null

  // Notes on mount and after every capture — a written note appears in Browse.
  useEffect(() => {
    let cancelled = false
    client
      .listNotes()
      .then((next) => {
        if (cancelled) return
        setNotes(next)
        setNotesError(null)
        setNotesLoadedId(notesRequestId)
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setNotesError(errorMessage(cause))
        setNotesLoadedId(notesRequestId)
      })
    return () => {
      cancelled = true
    }
  }, [client, notesRequestId])

  useEffect(() => {
    if (toast === null) {
      return
    }
    const timer = window.setTimeout(() => setToast(null), 2500)
    return () => window.clearTimeout(timer)
  }, [toast])

  async function handleCapture(draft: CaptureDraft): Promise<void> {
    // A rejection propagates: CaptureScreen keeps the text and shows the error.
    await client.capture(draft)
    setToast('Captured')
    setNotesRequestId((id) => id + 1)
  }

  return (
    <div className="shell">
      <main className="screen-host">
        {readerOpen && selectedPath !== null ? (
          <ReaderScreen
            client={client}
            path={selectedPath}
            onBack={() => {
              setSelectedPath(null)
              setScreen('browse')
            }}
          />
        ) : screen === 'browse' ? (
          <BrowseScreen
            notes={notes}
            loading={notesLoading}
            error={notesError}
            onOpen={setSelectedPath}
            onRetry={() => setNotesRequestId((id) => id + 1)}
          />
        ) : (
          <CaptureScreen onCapture={handleCapture} />
        )}
      </main>
      <Toast message={toast} />
      <TabBar
        active={screen}
        onNavigate={(next) => {
          setScreen(next)
          setSelectedPath(null)
        }}
      />
    </div>
  )
}
