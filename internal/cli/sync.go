// sync.go — `brainbag sync`: git-based store sync (the approved pick; no
// upstream analog). Default run stages + commits pending changes; --push
// pushes when a remote exists (clear error when none); --pull pulls
// --ff-only (spec command map).
package cli

import (
	"fmt"

	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/henrihjm/brainbag/internal/store"
	"github.com/spf13/cobra"
)

func newSyncCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "sync",
		Short: "Commit (and optionally push/pull) the store with git",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			message, _ := cmd.Flags().GetString("message")
			push, _ := cmd.Flags().GetBool("push")
			pull, _ := cmd.Flags().GetBool("pull")

			root, err := store.Root()
			if err != nil {
				return failJSON(cmd, "store_root", err, "set BASIC_MEMORY_HOME to a writable directory")
			}
			// A missing store is "not a git repo" in the spec's sense —
			// create it so git init can bootstrap a fresh machine.
			if err := store.Ensure(root); err != nil {
				return failJSON(cmd, "store_root", err, "check that BASIC_MEMORY_HOME points somewhere writable")
			}

			// Plan first so a bad request (e.g. --pull with diverged
			// history, --push with no remote) fails before touching git.
			st, err := store.Inspect(cmd.Context(), root)
			if err != nil {
				return failJSON(cmd, "sync_inspect_failed", err, "the store directory could not be inspected for git state")
			}
			plan, err := store.SyncPlan(st, pull, push, message)
			if err != nil {
				return failJSON(cmd, "sync_plan_failed", err, "adjust the flags (drop --pull, or add a remote with `git remote add origin …` inside the store)")
			}

			res, err := store.Sync(cmd.Context(), root, plan)
			if err != nil {
				return failJSON(cmd, "sync_failed", err, "git reported an error inside the store — check `git -C ~/basic-memory status`")
			}

			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "sync", Data: res})
			}
			out := cmd.OutOrStdout()
			if res.Inited {
				fmt.Fprintln(out, "initialized git repo in the store")
			}
			if res.Pulled {
				fmt.Fprintln(out, "pulled (fast-forward)")
			}
			if res.Commit != "" {
				fmt.Fprintf(out, "committed %s (%d changed files)\n", res.Commit, res.Changed)
			} else {
				fmt.Fprintln(out, "nothing to commit — store is clean")
			}
			if res.Pushed {
				fmt.Fprintln(out, "pushed")
			}
			return nil
		},
	}
	cmd.Flags().String("message", "", "commit message (default: brainbag sync: N changed files)")
	cmd.Flags().Bool("push", false, "push to the configured remote")
	cmd.Flags().Bool("pull", false, "pull first (--ff-only)")
	addJSONFlag(cmd)
	return cmd
}
