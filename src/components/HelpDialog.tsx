import { useEffect, useRef } from 'react'

interface HelpDialogProps {
  open: boolean
  onClose: () => void
}

const MCP_COMMAND = 'uvx --prerelease=allow basic-memory mcp'

/**
 * The built-in "How to use" guide. Rendered as an accessible overlay dialog
 * (jsdom has no HTMLDialogElement.showModal, and the native element buys
 * nothing here): Escape and the backdrop close it, focus lands on the close
 * button on open, and the content is a plain document so it reads the same
 * in the packaged app and in browser dev mode.
 *
 * Every claim below matches what the app can do today. When a follow-up PR
 * lands a feature named under "Not built yet", move it up, don't leave it.
 */
export function HelpDialog({ open, onClose }: HelpDialogProps) {
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="help-backdrop" onClick={onClose} data-testid="help-backdrop">
      <div
        className="help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="help-header">
          <h2 id="help-title">How to use PT</h2>
          <button type="button" ref={closeRef} className="help-close" onClick={onClose} aria-label="Close guide">
            ×
          </button>
        </header>
        <div className="help-body">
          <HelpGuide />
        </div>
      </div>
    </div>
  )
}

/** The guide itself: usable inside the dialog or anywhere else. */
export function HelpGuide() {
  return (
    <article className="help-guide">
      <p className="help-lead">
        PT is a window onto your <strong>vault</strong>: one folder of Markdown notes that every
        AI tool you use can read and write through{' '}
        <a href="https://github.com/basicmachines-co/basic-memory" target="_blank" rel="noreferrer">
          basic-memory
        </a>
        . Tell any connected tool something once, and the next tool, and this app, can see it.
        Nothing here needs an account or a server: the vault is just files on this Mac.
      </p>

      <section>
        <h3>1. Pick your vault</h3>
        <p>
          On first launch, accept the suggested folder (<code>~/basic-memory</code>, the
          basic-memory default) or point at any folder of <code>.md</code> files. The path shows at
          the bottom of the left pane. If the folder does not exist yet, create it:
        </p>
        <pre>mkdir -p ~/basic-memory</pre>
      </section>

      <section>
        <h3>2. Connect your AI tools</h3>
        <p>
          Each tool talks to the vault through one MCP server command. The brainbag installer (
          <code>./install.sh</code>) registers it in Claude Code for you; for Claude Desktop, Cursor,
          Codex, and VS Code, paste the template from the repo&apos;s <code>configs/</code> folder.
          Every template starts the same server:
        </p>
        <pre>{MCP_COMMAND}</pre>
        <p>
          Check Claude Code with <code>claude mcp list</code>: you want a line for{' '}
          <code>basic-memory</code>.
        </p>
      </section>

      <section>
        <h3>3. Save something</h3>
        <p>In any connected tool, just ask in plain language. Good prompts:</p>
        <ul>
          <li>&ldquo;Remember that I prefer pnpm over npm.&rdquo;</li>
          <li>&ldquo;Make a note of this decision and why we rejected the alternatives.&rdquo;</li>
          <li>&ldquo;Save what we learned about the auth bug as a note.&rdquo;</li>
        </ul>
        <p>
          The tool writes a Markdown file into the vault. With the Claude Code plugin installed,{' '}
          <code>/basic-memory:remember</code> does the same in one command.
        </p>
      </section>

      <section>
        <h3>4. Recall it anywhere</h3>
        <p>Open a different tool (or a fresh session) and ask:</p>
        <ul>
          <li>&ldquo;What do you know about me?&rdquo;</li>
          <li>&ldquo;What did we decide about the vault format?&rdquo;</li>
          <li>&ldquo;Search my notes for the deploy checklist.&rdquo;</li>
        </ul>
        <p>
          Search is semantic as well as full-text, so a note comes back even when the words differ.
        </p>
      </section>

      <section>
        <h3>5. Browse and edit</h3>
        <ul>
          <li>
            <strong>Left pane:</strong> the search box filters titles; folders mirror the vault&apos;s
            subfolders; tag chips come from each note&apos;s <code>tags:</code> frontmatter.
          </li>
          <li>
            <strong>Center pane:</strong> the selected note&apos;s Markdown, read-only for now.
          </li>
          <li>
            <strong>Edit anywhere:</strong> open the vault folder in Obsidian, VS Code, or any
            editor. Press <strong>Refresh</strong> above the note list to see changes made outside
            the app.
          </li>
          <li>
            <strong>Sync:</strong> put the vault folder under git or any file sync to carry it across
            machines.
          </li>
        </ul>
      </section>

      <section>
        <h3>Not built yet</h3>
        <p>
          In-app editing, full-text search across note bodies, detection of which AI clients are
          configured, and the live activity feed are coming in follow-up releases. Until then the
          panels say so instead of pretending.
        </p>
      </section>

      <section>
        <h3>If something is off</h3>
        <ul>
          <li>
            <strong>&ldquo;Vault folder was not found&rdquo;:</strong> create it (step 1) or pick
            another folder.
          </li>
          <li>
            <strong>A tool does not remember anything:</strong> its MCP config is missing. Re-run{' '}
            <code>./install.sh</code> for Claude Code, or paste the client&apos;s template from{' '}
            <code>configs/</code>.
          </li>
          <li>
            <strong>Install errors mentioning dependency resolution:</strong> every{' '}
            <code>uv</code>/<code>uvx</code> command that touches basic-memory needs{' '}
            <code>--prerelease=allow</code>.
          </li>
          <li>
            <strong>Notes written by a tool are not listed:</strong> press Refresh; if they are still
            missing, check the tool is pointed at the same folder shown at the bottom of the left
            pane.
          </li>
        </ul>
      </section>
    </article>
  )
}
