// ask.go — `brainbag ask <question>`: compose + delegate (the approved
// pick). Composes store context via `bm tool search-notes --json` (top N,
// default 8), reads the top notes, and hands the composed prompt to the
// first available agent CLI (claude -p, then codex exec). No agent found,
// or --no-delegate: print the composed context with a one-line note — exit
// 0 either way (spec command map).
package cli

import (
	"context"
	"fmt"
	"os/exec"

	"github.com/henrihjm/brainbag/internal/agents"
	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

// agentRunner runs an agent CLI in one-shot mode over a composed prompt.
// Split from agents.PickAgent so tests can stub the subprocess.
type agentRunner func(ctx context.Context, agent agents.Agent, prompt string) (string, error)

// runAgentProcess is the real runner: one-shot prompt argv, stdout
// captured, stderr left on our stderr.
func runAgentProcess(ctx context.Context, agent agents.Agent, prompt string) (string, error) {
	cmd := exec.CommandContext(ctx, agent.Binary, agent.PromptArgv(prompt)...)
	out, err := cmd.Output()
	return string(out), err
}

func newAskCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "ask <question>",
		Short: "Ask over the store: compose context, delegate to claude/codex (or print it)",
		Args:  cobra.MinimumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			question := joinWords(args)
			noDelegate, _ := cmd.Flags().GetBool("no-delegate")
			notes, _ := cmd.Flags().GetInt("notes")

			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}

			// 1. Compose: top-N search + note bodies.
			raw, err := bmcli.SearchNotesJSON(cmd.Context(), question, bm.SearchOptions{PageSize: notes})
			if err != nil {
				return failJSON(cmd, "ask_search_failed", err, "the uv lane could not search — run `brainbag doctor`")
			}
			hits, err := bm.ParseSearchResults(raw)
			if err != nil {
				return failJSON(cmd, "ask_parse_failed", err, "unexpected search-notes output shape")
			}
			notesText := readNotes(cmd.Context(), bmcli, hits)
			composed := agents.ComposeContext(question, notesText)

			// 2. Delegate or fall back — both exit 0.
			delegated := false
			agentName := ""
			answer := ""
			if !noDelegate {
				if agent, ok := agents.PickAgent(exec.LookPath); ok {
					ans, err := o.agentRun(cmd.Context(), agent, composed)
					if err != nil {
						return failJSON(cmd, "ask_agent_failed", err, fmt.Sprintf("%s ran but failed — re-run with --no-delegate to get the composed context", agent.Binary))
					}
					delegated, agentName, answer = true, agent.Binary, ans
				}
			}

			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "ask", Data: map[string]any{
					"delegated": delegated,
					"agent":     agentName,
					"context":   composed,
					"answer":    answer,
				}})
			}
			out := cmd.OutOrStdout()
			if delegated {
				fmt.Fprint(out, answer)
			} else {
				fmt.Fprintln(out, "no agent CLI available (or --no-delegate) — composed context below")
				fmt.Fprint(out, composed)
			}
			return nil
		},
	}
	cmd.Flags().Bool("no-delegate", false, "print the composed context instead of delegating to an agent CLI")
	cmd.Flags().Int("notes", 8, "top N notes to compose into the context")
	addJSONFlag(cmd)
	return cmd
}

// readNotes fetches the body of each hit (best-effort: hits whose bodies
// cannot be read still contribute their title line via the search hit).
func readNotes(ctx context.Context, bmcli *bm.CLI, hits []bm.SearchResult) []agents.Note {
	notes := make([]agents.Note, 0, len(hits))
	for _, hit := range hits {
		note := agents.Note{Title: hit.Title, Permalink: hit.Permalink}
		if hit.Permalink != "" {
			if body, err := bmcli.ReadNoteText(ctx, hit.Permalink); err == nil {
				note.Content = body
			}
		}
		notes = append(notes, note)
	}
	return notes
}

// joinWords turns unquoted multi-word questions into one string
// (`brainbag ask what do you know about me` works like a quoted ask).
func joinWords(args []string) string {
	out := ""
	for i, a := range args {
		if i > 0 {
			out += " "
		}
		out += a
	}
	return out
}
