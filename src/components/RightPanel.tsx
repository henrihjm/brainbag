interface RightPanelProps {
  onHelp: () => void
}

/**
 * Right pane: the three-step "Getting started" summary, then the MCP client
 * rows and live activity feed placeholders that land in follow-up PRs. Copy
 * is deliberately honest about what the app cannot know yet — it never
 * implies a client is "running".
 */
export function RightPanel({ onHelp }: RightPanelProps) {
  return (
    <aside className="pane right-panel" aria-label="MCP and activity">
      <section>
        <h3>Getting started</h3>
        <ol className="steps">
          <li>
            <strong>Connect a tool.</strong> <code>./install.sh</code> wires Claude Code; other
            clients paste a template from <code>configs/</code>.
          </li>
          <li>
            <strong>Save something.</strong> Tell the tool <em>“Remember that…”</em> and it writes
            a note into this vault.
          </li>
          <li>
            <strong>Recall it anywhere.</strong> In any connected tool, ask <em>“What do you know
            about me?”</em>
          </li>
        </ol>
        <button type="button" className="help-button" onClick={onHelp}>
          Open the full guide
        </button>
      </section>
      <section>
        <h3>MCP clients</h3>
        <p className="panel-hint">
          Client detection lands in a follow-up PR. Each client will report
          Configured or Not detected — never Running, because a config file cannot
          prove liveness. Until then, check with <code>claude mcp list</code>.
        </p>
      </section>
      <section>
        <h3>Activity</h3>
        <p className="panel-hint">
          The live activity feed lands in a follow-up PR: file changes from any
          writer — AI tools, editors, this app — streamed from the vault watcher.
          Until then, press Refresh in the left pane.
        </p>
      </section>
    </aside>
  )
}
