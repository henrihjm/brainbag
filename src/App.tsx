import { useEffect, useState } from 'react'
import { EditorPane } from './components/EditorPane'
import { HelpDialog } from './components/HelpDialog'
import { NoVault } from './components/NoVault'
import { NotesSidebar } from './components/NotesSidebar'
import { RightPanel } from './components/RightPanel'
import type { Note, VaultStatus } from './vault/types'
import { createVaultClient, type VaultClient } from './vault/VaultClient'
import './App.css'

interface AppProps {
  /** Injectable for tests and component development; defaults by environment. */
  client?: VaultClient
}

/**
 * Three-pane shell over the vault: notes sidebar, editor placeholder, right
 * panel. Owns the two states that carry a decision this milestone — No vault
 * (picker with the basic-memory suggestion) and Ready (panes populated) — and
 * the built-in "How to use" guide, reachable from every state.
 * Editing · clean/dirty, conflict, and delete states arrive with the editor
 * and CRUD PRs.
 *
 * Loading states are derived, not stored: notes are "loading" while the loaded
 * batch belongs to a different vault path than the current one. State changes
 * happen in async resolutions and event handlers only, never synchronously in
 * an effect body.
 */
export default function App({ client = createVaultClient() }: AppProps) {
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [statusRequestId, setStatusRequestId] = useState(0)
  const [notes, setNotes] = useState<Note[]>([])
  const [notesFor, setNotesFor] = useState<string | null>(null)
  const [notesError, setNotesError] = useState<string | null>(null)
  const [notesRequestId, setNotesRequestId] = useState(0)
  const [selected, setSelected] = useState<Note | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)

  const ready = status !== null && status.vaultPath !== null && status.exists
  const vaultKey = ready && status !== null ? status.vaultPath : null
  const notesLoading = vaultKey !== null && notesFor !== vaultKey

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
  }, [client, statusRequestId])

  useEffect(() => {
    if (vaultKey === null) {
      return
    }
    let cancelled = false
    client
      .listNotes()
      .then((next) => {
        if (cancelled) return
        setNotes(next)
        setNotesFor(vaultKey)
        setNotesError(null)
      })
      .catch((cause: unknown) => {
        if (cancelled) return
        setNotesFor(vaultKey)
        setNotesError(errorMessage(cause))
      })
    return () => {
      cancelled = true
    }
  }, [client, vaultKey, notesRequestId])

  async function handlePick(path: string): Promise<void> {
    const next = await client.pickVault(path)
    setSelected(null)
    setStatus(next)
  }

  function retryStatus(): void {
    setStatusRequestId((id) => id + 1)
  }

  function retryNotes(): void {
    setNotesRequestId((id) => id + 1)
  }

  function openHelp(): void {
    setHelpOpen(true)
  }

  function closeHelp(): void {
    setHelpOpen(false)
  }

  if (status === null) {
    if (statusError !== null) {
      return <StateScreen message={statusError} onRetry={retryStatus} />
    }
    return (
      <p className="loading-screen" role="status">
        Loading vault…
      </p>
    )
  }

  if (!ready) {
    return (
      <>
        <NoVault status={status} onPick={handlePick} onHelp={openHelp} />
        <HelpDialog open={helpOpen} onClose={closeHelp} />
      </>
    )
  }

  return (
    <div className="shell">
      <NotesSidebar
        notes={notes}
        loading={notesLoading}
        error={notesError}
        selectedPath={selected?.path ?? null}
        vaultPath={status.vaultPath}
        onSelect={setSelected}
        onRetry={retryNotes}
        onHelp={openHelp}
      />
      <EditorPane note={selected} onHelp={openHelp} />
      <RightPanel onHelp={openHelp} />
      <HelpDialog open={helpOpen} onClose={closeHelp} />
    </div>
  )
}

function StateScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="no-vault" aria-label="Vault error">
      <div className="no-vault-card">
        <h1>PT</h1>
        <p className="vault-missing" role="alert">
          Couldn’t reach the vault: {message}
        </p>
        <button type="button" className="primary" onClick={onRetry}>
          Retry
        </button>
      </div>
    </main>
  )
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
