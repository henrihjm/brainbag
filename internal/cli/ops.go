// ops.go — shared plumbing for the operational commands (install, init,
// doctor, status, search, ask, capture, sync, serve, mcp, import): the
// --json flag contract and envelope emission. Every non-server command
// accepts --json and emits exactly one JSON value on stdout; human output
// is suppressed in JSON mode (spec: "Uniform JSON").
package cli

import (
	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

// addJSONFlag registers the uniform --json flag on a command.
func addJSONFlag(cmd *cobra.Command) {
	cmd.Flags().Bool("json", false, "emit a single machine-readable JSON envelope on stdout")
}

// jsonFlag reports whether the command runs in JSON mode.
func jsonFlag(cmd *cobra.Command) bool {
	v, err := cmd.Flags().GetBool("json")
	return err == nil && v
}

// emit writes exactly one JSON envelope to stdout. The print error is
// returned so success paths surface a broken stdout as a non-zero exit.
func emit(cmd *cobra.Command, env jsonout.Envelope) error {
	return jsonout.Print(cmd.OutOrStdout(), env)
}

// failJSON emits the failure envelope in JSON mode (stdout carries the
// machine-readable record) and always returns err so the command exits
// non-zero — Cobra prints the returned error to stderr, which is where
// diagnostics belong when stdout is reserved for the envelope.
func failJSON(cmd *cobra.Command, code string, err error, hint string) error {
	if jsonFlag(cmd) {
		_ = emit(cmd, jsonout.Envelope{ // the original failure matters more than a broken stdout
			OK:      false,
			Command: cmd.Name(),
			Error:   jsonout.Fail(code, err.Error(), hint),
		})
	}
	return err
}

// resolveBM resolves the basic-memory CLI, emitting the failure envelope in
// JSON mode when it cannot be located.
func resolveBM(cmd *cobra.Command, o *options) (*bm.CLI, error) {
	c, err := o.bmCLIOrReal()
	if err != nil {
		return nil, failJSON(cmd, "bm_not_found", err, "run `brainbag install` first")
	}
	return c, nil
}

// registerOperationalCommands attaches the knowledge-layer command surface
// to the root (spec command map: install, init, doctor, status, search, ask,
// capture, sync, serve, mcp, import, plus the man generator; `completion`
// is Cobra's generated command).
func registerOperationalCommands(root *cobra.Command, o *options) {
	root.AddCommand(
		newInstallCommand(o),
		newInitCommand(o),
		newDoctorCommand(o),
		newStatusCommand(o),
		newSearchCommand(o),
		newAskCommand(o),
		newCaptureCommand(o),
		newSyncCommand(o),
		newServeCommand(o),
		newMCPCommand(o),
		newImportCommand(o),
		newManCommand(),
	)
}
