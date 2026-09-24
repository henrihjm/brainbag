// mcp.go — `brainbag mcp`: run the stdio MCP server (passthrough). For
// humans and debugging — client configs keep registering the bare `uvx`
// form (spec invariant: the registration string stays verbatim, so no
// --json flag on this server command).
package cli

import (
	"github.com/spf13/cobra"
)

func newMCPCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "mcp",
		Short: "Run the basic-memory MCP server on stdio (debug/human passthrough)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			project, _ := cmd.Flags().GetString("project")
			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			argv := []string{"mcp"}
			if project != "" {
				argv = append(argv, "--project", project)
			}
			// Block on the upstream server; its lifecycle is ours.
			return bmcli.Stream(cmd.Context(), argv...)
		},
	}
	cmd.Flags().String("project", "", "restrict to one basic-memory project")
	return cmd
}
