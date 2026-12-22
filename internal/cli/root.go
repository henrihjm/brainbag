// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Package cli assembles the brainbag command surface. Commands ship here as
// later PRs add them (spec: upgrade, rollback, changelog, smoke).
package cli

import (
	"github.com/spf13/cobra"
)

// NewRootCommand builds the root command. Commands: version, channel,
// changelog, smoke; later PRs add upgrade/rollback. Options inject test
// seams — production builds pass none.
func NewRootCommand(version string, opts ...Option) *cobra.Command {
	o := &options{}
	for _, apply := range opts {
		apply(o)
	}
	root := &cobra.Command{
		Use:          "brainbag",
		Short:        "Upgrade and version manager for the brainbag knowledge layer",
		Version:      version,
		SilenceUsage: true,
	}
	root.AddCommand(newVersionCommand(version))
	root.AddCommand(newChannelCommand())
	root.AddCommand(newChangelogCommand(version, o))
	root.AddCommand(newSmokeCommand(o))
	return root
}

// Execute runs the CLI; main maps the returned error to an exit code. Cobra
// has already printed the error by the time Execute returns.
func Execute(version string) error {
	return NewRootCommand(version).Execute()
}
