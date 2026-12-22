package cli

import (
	"fmt"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"github.com/henrihjm/brainbag/internal/mcp"
	"github.com/henrihjm/brainbag/internal/smoke"
	"github.com/henrihjm/brainbag/internal/state"
	"github.com/henrihjm/brainbag/internal/wiring"
)

// newSmokeCommand runs the post-upgrade smoke test on demand: the MCP
// handshake plus a recall check in a disposable context, against the exact
// pinned server command (spec: Post-upgrade smoke test).
func newSmokeCommand(o *options) *cobra.Command {
	var (
		basicMemoryVersion string
		timeout            time.Duration
	)
	cmd := &cobra.Command{
		Use:   "smoke",
		Short: "Run the MCP smoke test (handshake + recall check) in a disposable context",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := state.Load()
			if err != nil {
				return err
			}
			version := resolveSmokeVersion(basicMemoryVersion, st.BasicMemoryVersion)
			spawner := smoke.Spawner(mcp.CmdSpawner{})
			if o.spawner != nil {
				spawner = o.spawner
			}
			out := cmd.OutOrStdout()
			fmt.Fprintf(out, "smoke: server command: %s\n", strings.Join(wiring.ServerCommand(version), " "))
			fmt.Fprintf(out, "smoke: isolation: disposable config dir and store; the user's basic-memory store is never written\n")
			res, err := smoke.Run(cmd.Context(), spawner, smoke.Options{
				BasicMemoryVersion: version,
				Timeout:            timeout,
			})
			if err != nil {
				return err
			}
			fmt.Fprintf(out, "smoke: handshake OK — server %q (version %s)\n", res.ServerInfo.Name, res.ServerInfo.Version)
			fmt.Fprintf(out, "smoke: recall OK — marker %s found: %s\n", res.RecallToken, res.RecallSnippet)
			fmt.Fprintf(out, "smoke: disposable context %s removed\n", res.ContextDir)
			return nil
		},
	}
	cmd.Flags().StringVar(&basicMemoryVersion, "basic-memory", "",
		"basic-memory version to test (default: recorded state, else the tested constant)")
	cmd.Flags().DurationVar(&timeout, "timeout", smoke.DefaultTimeout,
		"budget for the whole run (a first resolve may download packages)")
	return cmd
}

// resolveSmokeVersion picks the version to test: the explicit flag, then the
// state's recorded basic-memory version, then the tested constant.
func resolveSmokeVersion(flagVersion, stateVersion string) string {
	switch {
	case flagVersion != "":
		return flagVersion
	case stateVersion != "":
		return stateVersion
	default:
		return smoke.FallbackBasicMemoryVersion
	}
}
