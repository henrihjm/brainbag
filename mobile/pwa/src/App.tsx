import { useEffect, useState } from 'react'
import { BrowseScreen } from './components/BrowseScreen'
import { CaptureScreen } from './components/CaptureScreen'
import { ReaderScreen } from './components/ReaderScreen'
import { DegradedBanner } from './components/DegradedBanner'
import { QueueBadge } from './components/QueueBadge'
import { TabBar, type Tab } from './components/TabBar'
import { Toast } from './components/Toast'
import { errorMessage } from './lib/errors'
import { createCaptureQueue, type CaptureQueue } from './queue/CaptureQueue'
import type { CaptureDraft, NotePath, NoteSummary, VaultStatus } from './vault/types'
import { createVaultClient, type VaultClient } from './vault/VaultClient'
import './App.css'

interface AppProps {
  /** Injectable for tests and component development; defaults by convention. */
  client?: VaultClient
  /** Injectable alongside the client; feeds the queue badge. */
  queue?: CaptureQueue
}

/**
 * Mobile shell: Capture (the default screen), Browse, and Reader as a detail
 * over Browse. Same seam discipline as the root app — components depend only
 * on the VaultClient interface, injected via props.
 *
 * Loading is derived, not stored: notes are "loading" while the loaded batch
 * belongs to an older request than the current one (root-app convention).
 */
export default function App({
  client = createVaultClient(),
  queue = createCaptureQueue(),
}: AppProps) {
  const [screen, setScreen] = useState<Tab>('capture')
  const [selectedPath, setSelectedPath] = useState<NotePath | null>(null)
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [notesError, setNotesError] = useState<string | null>(null)
  const [notesRequestId, setNotesRequestId] = useState(1)
  const [notesLoadedId, setNotesLoadedId] = useState(0)
  const [queueCount, setQueueCount] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  const notesLoading = notesRequestId !== notesLoadedId
  const readerOpen = screen === 'browse' && selectedPath !== null

  // Vault status on mount — drives the degraded-search banner.
  useEffect(() => {
    let cancelled = false
    client
      .vaultStatus()
      .then((next) => {
        if (!cancelled) setStatus(next)
      })
      .catch((cause: unknown) => {
        if (!cancelled) setStatusError(errorMessage(cause))
      })
    return () => {
      cancelled = true
    }
  }, [client])

  // Queue count on mount and on every queue change — the badge's source.
  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      queue
        .count()
        .then((count) => {
          if (!cancelled) setQueueCount(count)
        })
        .catch((cause: unknown) => {
          if (cancelled) return
          setQueueCount(0)
          // Surfaced, not swallowed — the badge is off the critical path, but
          // a dead queue reader must be visible in the console.
          console.error('Queue count failed:', cause)
        })
    }
    refresh()
    const unsubscribe = queue.subscribe(refresh)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [queue])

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
      <header className="app-header">
        <h1 className="brand">brainbag</h1>
        <QueueBadge count={queueCount} />
      </header>
      <DegradedBanner visible={status !== null && !status.searchAvailable} />
      {statusError !== null && (
        <div className="degraded-banner error" role="alert">
          Can’t reach the vault server — {statusError}
        </div>
      )}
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
