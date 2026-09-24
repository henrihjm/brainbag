// Package cli assembles the brainbag command surface. Commands ship here as
// later PRs add them (spec: upgrade, rollback, changelog, smoke).
package cli

import (
	"github.com/spf13/cobra"
)

// NewRootCommand builds the root command. Only `version` and `channel` are
// registered in this PR; later PRs add upgrade/rollback/changelog/smoke.
func NewRootCommand(version string) *cobra.Command {
	root := &cobra.Command{
		Use:          "brainbag",
		Short:        "Upgrade and version manager for the brainbag knowledge layer",
		Version:      version,
		SilenceUsage: true,
	}
	root.AddCommand(newVersionCommand(version))
	root.AddCommand(newChannelCommand())
	return root
}

// Execute runs the CLI; main maps the returned error to an exit code. Cobra
// has already printed the error by the time Execute returns.
func Execute(version string) error {
	return NewRootCommand(version).Execute()
}
