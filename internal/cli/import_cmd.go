// import_cmd.go — `brainbag import`: passthrough group over upstream
// importers (chatgpt | claude conversations | claude projects | memory-json)
// — added beyond the ten named commands so the README's import workflow runs
// through the CLI. Upstream importers take no project flags in 0.23.2
// (research art_ES2om7Ur §2.1); arbitrary extra args pass through verbatim.
package cli

import (
	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

func newImportCommand(o *options) *cobra.Command {
	group := &cobra.Command{
		Use:   "import",
		Short: "Import conversation history (chatgpt | claude conversations | claude projects | memory-json)",
	}

	group.AddCommand(
		passthroughCommand(o, "chatgpt <conversations.json>", []string{"import", "chatgpt"}),
		newImportClaudeCommand(o),
		passthroughCommand(o, "memory-json [json_path]", []string{"import", "memory-json"}),
	)
	return group
}

// newImportClaudeCommand mirrors the upstream nested group: `import claude
// conversations <file>` and `import claude projects`.
func newImportClaudeCommand(o *options) *cobra.Command {
	claude := &cobra.Command{
		Use:   "claude",
		Short: "Import Claude exports (conversations | projects)",
	}
	claude.AddCommand(
		passthroughCommand(o, "conversations <conversations.json>", []string{"import", "claude", "conversations"}),
		passthroughCommand(o, "projects", []string{"import", "claude", "projects"}),
	)
	return claude
}

// passthroughCommand builds a leaf that forwards args verbatim to the
// upstream importer. --json captures upstream stdout into the envelope;
// human mode streams the upstream output (colors/progress included).
func passthroughCommand(o *options, use string, upstreamArgs []string) *cobra.Command {
	cmd := &cobra.Command{
		Use:   use,
		Short: "Run the upstream basic-memory importer",
		Args:  cobra.ArbitraryArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			argv := append(append([]string{}, upstreamArgs...), args...)
			if jsonFlag(cmd) {
				out, err := bmcli.CaptureOutput(cmd.Context(), argv...)
				if err != nil {
					return failJSON(cmd, "import_failed", err, "the upstream importer failed — re-run without --json to see its live output")
				}
				return emit(cmd, jsonout.Envelope{OK: true, Command: cmd.Name(), Data: map[string]any{"output": out}})
			}
			return bmcli.Stream(cmd.Context(), argv...)
		},
	}
	addJSONFlag(cmd)
	return cmd
}

// compile-time guard tying the passthrough helper to the wrapper API.
var _ = bm.SearchOptions{}
