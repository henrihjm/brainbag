// Package cli assembles the brainbag command surface. Commands ship here as
// later PRs add them (spec: upgrade, rollback, changelog, smoke).
package cli

import (
	"github.com/spf13/cobra"
)

// NewRootCommand builds the root command. Only `version`, `channel`, and
// `changelog` are registered in this PR; later PRs add upgrade/rollback/smoke.
// Options inject test seams — production builds pass none.
func NewRootCommand(version string, opts ...Option) *cobra.Command {
	o := &options{}
	for _, apply := range opts {
		apply(o)
	}
	root := &cobra.Command{
		Use:               "brainbag",
		Short:             "The brainbag knowledge layer: setup, wiring, capture, recall, sync, and serving in one binary",
		Version:           version,
		SilenceUsage:      true,
		DisableAutoGenTag: true, // stable man pages (no embedded generation date)
	}
	root.AddCommand(newVersionCommand(version))
	root.AddCommand(newChannelCommand())
	root.AddCommand(newChangelogCommand(version, o))
	registerOperationalCommands(root, o)
	return root
}

// Execute runs the CLI; main maps the returned error to an exit code. Cobra
// has already printed the error by the time Execute returns.
func Execute(version string) error {
	return NewRootCommand(version).Execute()
}
