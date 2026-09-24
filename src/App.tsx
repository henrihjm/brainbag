import { useCallback, useEffect, useRef, useState } from 'react'
import { ConfirmDeleteDialog } from './components/ConfirmDeleteDialog'
import { EditorPane } from './components/EditorPane'
import { NoVault } from './components/NoVault'
import { NotesSidebar } from './components/NotesSidebar'
import { RightPanel } from './components/RightPanel'
import type { Note, VaultChangedEvent, VaultStatus } from './vault/types'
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
 * clean (Save disabled), dirty (unsaved marker), Conflict (external change
 * while dirty — exactly two outs), and save/reload failures.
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
  /** External change to the selected note that collided with an unsaved draft. */
  const [conflict, setConflict] = useState<VaultChangedEvent | null>(null)
  /** Note awaiting delete confirmation; null when no dialog is open. */
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const ready = status !== null && status.vaultPath !== null && status.exists
  const vaultKey = ready && status !== null ? status.vaultPath : null
  const notesLoading = vaultKey !== null && notesFor !== vaultKey

  // Latest selection/draft for the vault subscription below — a ref keeps the
  // subscription alive across keystrokes instead of resubscribing per edit.
  // Written in an effect, not during render (react-hooks/refs): watch events
  // arrive asynchronously, after the effect has committed.
  const editingRef = useRef<{ selected: Note | null; draftBody: string | null }>({
    selected: null,
    draftBody: null,
  })
  useEffect(() => {
    editingRef.current = { selected, draftBody }
  }, [selected, draftBody])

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

  // Stable: depends only on the client and state setters, so the watcher
  // effect below can list it without re-subscribing on every render.
  const reloadNote = useCallback(
    async (path: string): Promise<void> => {
      try {
        const fresh = await client.readNote(path)
        setSelected(fresh)
        setDraftBody(null)
        setConflict(null)
        setNotesRequestId((id) => id + 1)
      } catch (cause: unknown) {
        // The file may have vanished between the event and the read — say so
        // instead of leaving a silently stale selection.
        setActionError(`Could not reload ${path}: ${errorMessage(cause)}`)
      }
    },
    [client],
  )

  // Vault watch events drive the conflict flow: an external change to the
  // selected note either collides with an unsaved draft (banner) or, when the
  // editor is clean, auto-reloads the note. Activity attribution belongs to
  // the later activity-feed PR; this subscription only feeds the editor.
  useEffect(() => {
    if (!ready) {
      return
    }
    return client.onVaultChanged((event) => {
      const { selected: current, draftBody: draft } = editingRef.current
      if (current === null || event.path !== current.path) {
        return
      }
      if (draft !== null && draft !== current.body) {
        setConflict(event)
      } else {
        void reloadNote(current.path)
      }
    })
  }, [client, ready, reloadNote])

  function selectNote(note: Note): void {
    setSelected(note)
    setDraftBody(null)
    setActionError(null)
    setConflict(null)
  }

  /**
   * Shared body of Save and the conflict Overwrite path: write the draft
   * through the core, adopt the saved note, and refresh the list (the H1 may
   * have changed, which changes the derived title).
   */
  async function writeDraft(note: Note, body: string): Promise<void> {
    setSaving(true)
    setActionError(null)
    try {
      // Tags are owned by the frontmatter engine and untouched by the editor
      // in this milestone — pass the loaded note's tags straight through.
      const saved = await client.writeNote(note.path, {
        tags: note.tags,
        body,
      })
      setSelected(saved)
      setDraftBody(null)
      setConflict(null)
      setNotesRequestId((id) => id + 1)
    } catch (cause: unknown) {
      setActionError(errorMessage(cause))
    } finally {
      setSaving(false)
    }
  }

  async function handleSave(): Promise<void> {
    if (selected === null || draftBody === null) return
    await writeDraft(selected, draftBody)
  }

  async function handleConflictReload(): Promise<void> {
    if (selected === null) return
    await reloadNote(selected.path)
  }

  async function handleConflictOverwrite(): Promise<void> {
    if (selected === null || draftBody === null) return
    await writeDraft(selected, draftBody)
  }

  function handleRequestDelete(): void {
    setDeleteError(null)
    setDeleteTarget(selected)
  }

  /** Delete the confirmed note through the core; permanent, no trash. */
  async function confirmDelete(): Promise<void> {
    if (deleteTarget === null) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await client.deleteNote(deleteTarget.path)
      const deletedPath = deleteTarget.path
      setDeleteTarget(null)
      setNotesRequestId((id) => id + 1)
      // Drop the selection if the deleted note was open — the editor must not
      // keep showing a file that no longer exists.
      setSelected((current) => (current !== null && current.path === deletedPath ? null : current))
      setDraftBody(null)
      setConflict(null)
    } catch (cause: unknown) {
      // The dialog stays open with the error so nothing silently vanishes.
      setDeleteError(errorMessage(cause))
    } finally {
      setDeleting(false)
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
    setConflict(null)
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
        conflict={conflict}
        onChange={setDraftBody}
        onSave={() => {
          void handleSave()
        }}
        onDismissError={() => setActionError(null)}
        onConflictReload={() => {
          void handleConflictReload()
        }}
        onConflictOverwrite={() => {
          void handleConflictOverwrite()
        }}
        onRequestDelete={handleRequestDelete}
      />
      {deleteTarget !== null && (
        <ConfirmDeleteDialog
          note={deleteTarget}
          busy={deleting}
          error={deleteError}
          onCancel={() => {
            if (!deleting) {
              setDeleteTarget(null)
            }
          }}
          onConfirm={() => {
            void confirmDelete()
          }}
        />
      )}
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
