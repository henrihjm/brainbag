// serve.go — `brainbag serve`: the HTTP MCP server, `bm mcp --transport
// streamable-http` with passthrough flags (defaults 0.0.0.0:8000/mcp per
// upstream mcp.py in 0.23.2). This is the path a ChatGPT connector tunnels
// to. --json prints a one-shot startup summary, then the command blocks on
// the upstream server (spec command map).
package cli

import (
	"fmt"
	"strconv"

	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

func newServeCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "serve",
		Short: "Serve the store over HTTP MCP (streamable-http) for remote clients",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			host, _ := cmd.Flags().GetString("host")
			port, _ := cmd.Flags().GetInt("port")
			path, _ := cmd.Flags().GetString("path")
			project, _ := cmd.Flags().GetString("project")

			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			argv := bm.McpServeArgs(host, strconv.Itoa(port), path, project)

			if jsonFlag(cmd) {
				if err := emit(cmd, jsonout.Envelope{OK: true, Command: "serve", Data: map[string]any{
					"transport": "streamable-http",
					"host":      host,
					"port":      port,
					"path":      path,
					"project":   project,
					"upstream":  "basic-memory mcp --transport streamable-http",
				}}); err != nil {
					return err
				}
			} else {
				fmt.Fprintf(cmd.OutOrStdout(), "serving basic-memory MCP over streamable-http at %s:%s%s (ctrl-c to stop)\n", host, strconv.Itoa(port), path)
			}

			// Block on the upstream server; its lifecycle is ours.
			return bmcli.Stream(cmd.Context(), argv...)
		},
	}
	cmd.Flags().String("host", "0.0.0.0", "bind host")
	cmd.Flags().Int("port", 8000, "bind port")
	cmd.Flags().String("path", "/mcp", "HTTP path")
	cmd.Flags().String("project", "", "restrict to one basic-memory project")
	addJSONFlag(cmd)
	return cmd
}
