import { useEffect, useState } from 'react'
import { EditorPane } from './components/EditorPane'
import { NoVault } from './components/NoVault'
import { NotesSidebar } from './components/NotesSidebar'
import { RightPanel } from './components/RightPanel'
import type { Note, VaultStatus } from './vault/types'
import { errorMessage } from './errors'
import { createVaultClient, type VaultClient } from './vault/VaultClient'
import './App.css'

interface AppProps {
  /** Injectable for tests and component development; defaults by environment. */
  client?: VaultClient
}

/**
 * Three-pane shell over the vault: notes sidebar, editor, right panel. Owns
 * the states that carry a decision this milestone — No vault (picker with the
 * basic-memory suggestion), Ready (panes populated), and the editing states:
 * clean (Save disabled), dirty (unsaved marker), and save failures. Conflict
 * handling for external vault writes lands with the watcher wiring.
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
  /** Unsaved editor text; null when clean. Non-null means a draft exists. */
  const [draftBody, setDraftBody] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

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

  function selectNote(note: Note): void {
    setSelected(note)
    setDraftBody(null)
    setActionError(null)
  }

  async function handleSave(): Promise<void> {
    if (selected === null || draftBody === null) return
    setSaving(true)
    setActionError(null)
    try {
      // Tags are owned by the frontmatter engine and untouched by the editor
      // in this milestone — pass the loaded note's tags straight through.
      const saved = await client.writeNote(selected.path, {
        tags: selected.tags,
        body: draftBody,
      })
      setSelected(saved)
      setDraftBody(null)
      // The H1 may have changed, which changes the derived title in the list.
      setNotesRequestId((id) => id + 1)
    } catch (cause: unknown) {
      setActionError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  async function handleCreate(path: string, title: string): Promise<void> {
    // New notes start with an H1 so the derived title chain (frontmatter →
    // first H1 → filename) yields the title that was typed. Rejections
    // propagate: the create form catches and shows them inline.
    const created = await client.writeNote(path, { tags: [], body: `# ${title}\n` })
    setNotesRequestId((id) => id + 1)
    setSelected(created)
    setDraftBody(null)
    setActionError(null)
  }

  async function handlePick(path: string): Promise<void> {
    const next = await client.pickVault(path)
    setSelected(null)
    setDraftBody(null)
    setStatus(next)
  }

  function retryStatus(): void {
    setStatusRequestId((id) => id + 1)
  }

  function retryNotes(): void {
    setNotesRequestId((id) => id + 1)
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
    return <NoVault status={status} onPick={handlePick} />
  }

  return (
    <div className="shell">
      <NotesSidebar
        notes={notes}
        loading={notesLoading}
        error={notesError}
        selectedPath={selected?.path ?? null}
        vaultPath={status.vaultPath}
        onSelect={selectNote}
        onRetry={retryNotes}
        onCreate={handleCreate}
      />
      <EditorPane
        key={selected?.path ?? 'empty'}
        note={selected}
        draftBody={draftBody}
        saving={saving}
        actionError={actionError}
        onChange={setDraftBody}
        onSave={() => {
          void handleSave()
        }}
        onDismissError={() => setActionError(null)}
      />
      <RightPanel />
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
