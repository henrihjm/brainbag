import { useState } from 'react'
import { VaultError, type VaultStatus } from '../vault/types'

interface NoVaultProps {
  status: VaultStatus
  onPick: (path: string) => Promise<void>
  onHelp: () => void
}

/**
 * First-run state: explain what a vault is, suggest the basic-memory default
 * instead of guessing, and let the user point at any folder. In browser dev
 * mode the path is typed; the packaged app swaps this for the native folder
 * dialog when the core PR lands pick_vault.
 */
export function NoVault({ status, onPick, onHelp }: NoVaultProps) {
  const [path, setPath] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function pick(candidate: string): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await onPick(candidate)
    } catch (cause) {
      setError(cause instanceof VaultError ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="no-vault" aria-label="Choose a vault">
      <div className="no-vault-card">
        <h1>PT</h1>
        <p className="tagline">Your knowledge layer, on this Mac.</p>
        {status.vaultPath !== null && !status.exists && (
          <p className="vault-missing" role="alert">
            The configured vault folder was not found: <code>{status.vaultPath}</code>
          </p>
        )}
        <p className="no-vault-copy">
          A <strong>vault</strong> is the folder of Markdown notes your AI tools share through
          basic-memory. Pick it once — every note in it shows up here.
        </p>
        <button
          type="button"
          className="primary"
          disabled={busy}
          title={status.suggestedPath}
          onClick={() => void pick(status.suggestedPath)}
        >
          Use {status.suggestedPath}
        </button>
        <p className="or">or</p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void pick(path)
          }}
        >
          <input
            aria-label="Vault folder path"
            placeholder="/path/to/your/vault"
            value={path}
            onChange={(event) => setPath(event.currentTarget.value)}
          />
          <button type="submit" className="primary" disabled={busy || path.trim() === ''}>
            Use this folder
          </button>
        </form>
        {error !== null && (
          <p role="alert" className="pick-error">
            {error}
          </p>
        )}
        <button type="button" className="help-link" onClick={onHelp}>
          New here? How PT works
        </button>
      </div>
    </main>
  )
}
