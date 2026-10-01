// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

/**
 * Right pane skeleton: MCP client rows and the live activity feed land in
 * follow-up PRs. Copy is deliberately honest about what the app cannot know
 * yet — it never implies a client is "running".
 */
export function RightPanel() {
  return (
    <aside className="pane right-panel" aria-label="MCP and activity">
      <section>
        <h3>MCP clients</h3>
        <p className="panel-hint">
          Client detection lands in a follow-up PR. Each client will report
          Configured or Not detected — never Running, because a config file cannot
          prove liveness.
        </p>
      </section>
      <section>
        <h3>Activity</h3>
        <p className="panel-hint">
          The live activity feed lands in a follow-up PR: file changes from any
          writer — AI tools, editors, this app — streamed from the vault watcher.
        </p>
      </section>
    </aside>
  )
}
