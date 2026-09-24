// search.go — `brainbag search <query>`: wraps `bm tool search-notes`
// (top-level `search` does not exist upstream in 0.23.2 — research
// art_ES2om7Ur §2.2). Human output by default; passthrough of --project
// --tag --page-size --plain; --json surfaces the upstream JSON verbatim in
// data (native --json upstream).
package cli

import (
	"fmt"
	"strconv"

	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

func newSearchCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "search <query>",
		Short: "Search the knowledge store (basic-memory tool search-notes)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			query := args[0]
			project, _ := cmd.Flags().GetString("project")
			tag, _ := cmd.Flags().GetString("tag")
			pageSize, _ := cmd.Flags().GetInt("page-size")
			plain, _ := cmd.Flags().GetBool("plain")
			opts := bm.SearchOptions{Project: project, Tag: tag, PageSize: pageSize, Plain: plain}

			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}

			// --plain: pass the human-readable upstream output straight
			// through (--json and --plain are mutually exclusive upstream).
			if plain {
				out, err := bmcli.SearchNotesPlain(cmd.Context(), query, opts)
				if err != nil {
					return failJSON(cmd, "search_failed", err, "check the query or run `brainbag doctor`")
				}
				fmt.Fprint(cmd.OutOrStdout(), out)
				return nil
			}

			raw, err := bmcli.SearchNotesJSON(cmd.Context(), query, opts)
			if err != nil {
				return failJSON(cmd, "search_failed", err, "check the query or run `brainbag doctor`")
			}
			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "search", Data: raw})
			}
			results, err := bm.ParseSearchResults(raw)
			switch {
			case err != nil:
				// Unknown upstream shape: show the raw JSON rather than a
				// wrong table (never fabricate fields).
				fmt.Fprintln(cmd.OutOrStdout(), string(raw))
				return nil
			case len(results) == 0:
				fmt.Fprintln(cmd.OutOrStdout(), "no results")
				return nil
			}
			for _, r := range results {
				line := r.Permalink
				if line == "" {
					line = r.Title
				}
				if r.Title != "" && r.Permalink != "" {
					line = fmt.Sprintf("%s — %s", r.Title, r.Permalink)
				}
				fmt.Fprintln(cmd.OutOrStdout(), line)
			}
			return nil
		},
	}
	cmd.Flags().String("project", "", "restrict to one basic-memory project")
	cmd.Flags().String("tag", "", "filter by tag")
	cmd.Flags().Int("page-size", 10, "results per page")
	cmd.Flags().Bool("plain", false, "print upstream human-readable output verbatim")
	addJSONFlag(cmd)
	return cmd
}

// pageSizeArg renders --page-size for the upstream argv (kept next to the
// search command so the flag and the argv stay in one file).
func pageSizeArg(n int) string {
	return strconv.Itoa(n)
}
