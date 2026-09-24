import { useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import './App.css'

// Scaffold shell only — the vault UI (notes list, editor, MCP panel) lands in
// later PRs behind the VaultClient adapter. The greet call exists to exercise
// the Tauri IPC seam end-to-end in CI.
function App() {
  const [name, setName] = useState('')
  const [greetMsg, setGreetMsg] = useState('')

  async function greet() {
    setGreetMsg(await invoke('greet', { name }))
  }

  return (
    <main className="shell">
      <h1>PT</h1>
      <p className="tagline">Your knowledge layer, on this Mac.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void greet()
        }}
      >
        <input
          placeholder="Enter a name..."
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <button type="submit">Greet</button>
      </form>
      <p role="status">{greetMsg}</p>
    </main>
  )
}

export default App
