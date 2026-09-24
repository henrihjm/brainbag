// man.go — `brainbag man`: write the man page tree for the full command
// tree (Cobra doc generation, CLI-owned). --dest DIR writes files and
// prints their paths; the default --dest - streams a single brainbag(1) to
// stdout (spec command map).
package cli

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"
	"github.com/spf13/cobra/doc"
)

func newManCommand() *cobra.Command {
	cmd := &cobra.Command{
		Use:   "man",
		Short: "Write man pages for the full command tree",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			dest, _ := cmd.Flags().GetString("dest")
			root := cmd.Root()
			header := &doc.GenManHeader{Title: "BRAINBAG", Section: "1"}

			if dest == "-" {
				return doc.GenMan(root, header, cmd.OutOrStdout())
			}
			if err := os.MkdirAll(dest, 0o755); err != nil {
				return fmt.Errorf("create %s: %w", dest, err)
			}
			if err := doc.GenManTree(root, header, dest); err != nil {
				return fmt.Errorf("generate man tree: %w", err)
			}
			// Print every written path (the spec's "prints the paths").
			return filepath.Walk(dest, func(path string, info os.FileInfo, err error) error {
				if err != nil {
					return err
				}
				if !info.IsDir() {
					fmt.Fprintln(cmd.OutOrStdout(), path)
				}
				return nil
			})
		},
	}
	cmd.Flags().String("dest", "-", "output directory (default: a single brainbag.1 to stdout)")
	return cmd
}
