// Package agents owns ask's delegation lane (spec locked decision: compose +
// delegate — search-notes top N → context prompt → first available agent CLI,
// falling back to printing the composed context).
package agents

import (
	"fmt"
	"strings"
)

// Note is one store note composed into the ask context.
type Note struct {
	Title     string
	Permalink string
	Content   string
}

// ComposeContext builds the prompt handed to the delegated agent. Pure and
// unit-tested: the prompt names the question, quotes the notes, and demands
// citations so the answer stays grounded in the store.
func ComposeContext(question string, notes []Note) string {
	var b strings.Builder
	b.WriteString("You are answering a question using the user's personal knowledge store (basic-memory Markdown notes).\n\n")
	fmt.Fprintf(&b, "Question: %s\n\n", strings.TrimSpace(question))
	if len(notes) == 0 {
		b.WriteString("The store search returned no relevant notes.\n\n")
	} else {
		b.WriteString("Relevant notes from the store:\n\n")
		for _, n := range notes {
			title := firstNonEmpty(n.Title, n.Permalink, "untitled note")
			if n.Permalink != "" {
				fmt.Fprintf(&b, "### %s (%s)\n\n", title, n.Permalink)
			} else {
				fmt.Fprintf(&b, "### %s\n\n", title)
			}
			if body := strings.TrimSpace(n.Content); body != "" {
				fmt.Fprintf(&b, "%s\n\n", body)
			}
		}
	}
	b.WriteString("Answer the question using the notes above. Cite the note titles you used. If the notes do not contain the answer, say so plainly — do not invent facts.")
	return b.String()
}

// Agent is a delegatable agent CLI: binary name plus the subcommand/flag
// that introduces a one-shot prompt.
type Agent struct {
	Binary string
	Mode   string
}

// candidates is the delegation preference order (spec: claude first, then
// codex). claude -p and codex exec both take the prompt as one argument.
var candidates = []Agent{
	{Binary: "claude", Mode: "-p"},
	{Binary: "codex", Mode: "exec"},
}

// PickAgent returns the first candidate found by lookPath (injected for
// tests), or false when no agent CLI is available — the print-context
// fallback case.
func PickAgent(lookPath func(string) (string, error)) (Agent, bool) {
	for _, a := range candidates {
		if _, err := lookPath(a.Binary); err == nil {
			return a, true
		}
	}
	return Agent{}, false
}

// PromptArgv builds the delegation argv after the binary name.
func (a Agent) PromptArgv(prompt string) []string {
	return []string{a.Mode, prompt}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
