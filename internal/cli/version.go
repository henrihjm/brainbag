// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli

import (
	"fmt"
	"time"

	"github.com/spf13/cobra"

	"github.com/henrihjm/brainbag/internal/state"
)

// newVersionCommand reports the ldflags-injected brainbag version plus what
// the state file knows: channel, basic-memory current/previous, last upgrade
// (spec command table, `brainbag version`).
func newVersionCommand(version string) *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "Print installed versions, channel, and last upgrade time",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := state.Load()
			if err != nil {
				return err
			}
			out := cmd.OutOrStdout()
			fmt.Fprintf(out, "brainbag: %s\n", version)
			fmt.Fprintf(out, "channel: %s\n", st.Channel)
			fmt.Fprintf(out, "basic-memory: %s\n", basicMemoryLine(st))
			if !st.LastUpgradeAt.IsZero() {
				fmt.Fprintf(out, "last upgrade: %s\n", st.LastUpgradeAt.UTC().Format(time.RFC3339))
			}
			return nil
		},
	}
}

// basicMemoryLine renders "0.23.2 (previous: 0.23.1)" — or "not installed"
// before the first upgrade.
func basicMemoryLine(st state.State) string {
	if st.BasicMemoryVersion == "" {
		return "not installed"
	}
	if st.BasicMemoryPrevious != "" {
		return fmt.Sprintf("%s (previous: %s)", st.BasicMemoryVersion, st.BasicMemoryPrevious)
	}
	return st.BasicMemoryVersion
}
