// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli

import (
	"fmt"

	"github.com/spf13/cobra"

	"github.com/henrihjm/brainbag/internal/state"
)

// newChannelCommand shows or persists the release channel preference
// (spec command table, `brainbag channel [stable|edge]`). With no argument it
// prints the current channel; with one it validates and saves.
func newChannelCommand() *cobra.Command {
	return &cobra.Command{
		Use:       "channel [stable|edge]",
		Short:     "Show or set the release channel (stable | edge)",
		Args:      cobra.MatchAll(cobra.MaximumNArgs(1), cobra.OnlyValidArgs),
		ValidArgs: []string{state.ChannelStable, state.ChannelEdge},
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := state.Load()
			if err != nil {
				return err
			}
			out := cmd.OutOrStdout()
			if len(args) == 0 {
				fmt.Fprintf(out, "channel: %s\n", st.Channel)
				return nil
			}
			st.Channel = args[0]
			if err := state.Save(st); err != nil {
				return fmt.Errorf("save channel: %w", err)
			}
			fmt.Fprintf(out, "channel set to %s\n", st.Channel)
			return nil
		},
	}
}
