// install.go — `brainbag install`, the Go port of install.sh steps [1/5]–[4/5]
// plus the Claude Code plugin add-on hint the README documents (upstream's
// `bm install claude-code` does not exist in 0.23.2). Every step checks
// before acting, so re-runs report skip (spec: installer parity 1:1,
// idempotent).
package cli

import (
	"context"
	"fmt"
	"io"
	"os/exec"
	"strings"

	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/henrihjm/brainbag/internal/state"
	"github.com/henrihjm/brainbag/internal/uvtool"
	"github.com/spf13/cobra"
)

// astralInstall is the official uv installer, run exactly as install.sh runs
// it (parity: same script, same channel).
const astralInstall = "curl -LsSf https://astral.sh/uv/install.sh | sh"

// pluginAddOnCommands are the Claude Code plugin add-on commands from the
// README's "Claude Code plugin add-on" section — the working path until a
// basic-memory release ships `bm install claude-code`.
var pluginAddOnCommands = []string{
	"claude plugin marketplace add basicmachines-co/basic-memory",
	"claude plugin install basic-memory@basicmachines-co",
}

// installStep is one reported installer step (--json data carries these).
type installStep struct {
	Name   string `json:"name"`
	Status string `json:"status"` // ok | skip | fail
	Detail string `json:"detail,omitempty"`
}

func newInstallCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "install",
		Short: "Install uv + basic-memory and wire Claude Code (installer parity with install.sh steps 1–4)",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			steps, err := o.runInstall(cmd.Context(), cmd.OutOrStdout(), !jsonFlag(cmd))
			if err != nil {
				return failJSON(cmd, "install_failed", err, "fix the failing step and re-run; install is idempotent")
			}
			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "install", Data: map[string]any{"steps": steps}})
			}
			return nil
		},
	}
	addJSONFlag(cmd)
	return cmd
}

// runInstall executes the installer steps. Human lines stream to out as each
// step completes (when human is true); the returned steps are the JSON view.
func (o *options) runInstall(ctx context.Context, out io.Writer, human bool) ([]installStep, error) {
	runner := o.runnerOrReal()
	say := func(step, format string, a ...any) {
		if human {
			fmt.Fprintf(out, "==> %s\n", step)
			fmt.Fprintf(out, "    %s\n", fmt.Sprintf(format, a...))
		}
	}
	record := func(name, status, detail string) installStep {
		return installStep{Name: name, Status: status, Detail: detail}
	}
	var steps []installStep

	// [1/5] uv — official astral.sh installer when absent, then make the
	// fresh install visible via the ~/.local/bin fallback in Locate.
	if _, err := uvtool.Locate("uv"); err == nil {
		steps = append(steps, record("uv", "skip", "already installed"))
		say("[1/5] uv", "already installed — skipping")
	} else {
		say("[1/5] uv", "not found — running the official installer (https://astral.sh/uv)")
		if o2, err := runner.Run("sh", "-c", astralInstall); err != nil {
			detail := firstLine(o2)
			return append(steps, record("uv", "fail", detail)), fmt.Errorf("install uv: %w: %s", err, detail)
		}
		path, err := uvtool.Locate("uv")
		if err != nil {
			return append(steps, record("uv", "fail", err.Error())), fmt.Errorf("uv installer finished but uv is not findable: %w", err)
		}
		steps = append(steps, record("uv", "ok", path))
		say("[1/5] uv", "installed: %s", path)
	}
	uvPath, err := uvtool.Locate("uv")
	if err != nil {
		return steps, err
	}

	// [2/5] basic-memory — uv tool install with the flag applied internally.
	listing, err := runner.Run(uvPath, uvtool.UvToolListArgs()...)
	if err != nil {
		return steps, fmt.Errorf("uv tool list: %w: %s", err, firstLine(listing))
	}
	if uvToolHasBasicMemory(listing) {
		steps = append(steps, record("basic-memory", "skip", "already installed"))
		say("[2/5] basic-memory", "already installed — skipping")
	} else {
		if o2, err := runner.Run(uvPath, uvtool.UvToolInstallArgs("basic-memory")...); err != nil {
			detail := firstLine(o2)
			return append(steps, record("basic-memory", "fail", detail)), fmt.Errorf("uv tool install basic-memory: %w: %s", err, detail)
		}
		steps = append(steps, record("basic-memory", "ok", "installed via uv tool (prerelease flag applied internally)"))
		say("[2/5] basic-memory", "installed via uv tool (prerelease flag applied internally)")
	}

	// [3/5] Claude Code — register verbatim when the claude CLI exists;
	// otherwise print the exact command for later paste (install.sh wording).
	claudePath, claudeErr := exec.LookPath("claude")
	switch {
	case claudeErr != nil:
		fallback := fmt.Sprintf("claude mcp add basic-memory -- %s", uvtool.ServerCommand())
		steps = append(steps, record("claude-code", "skip", "claude CLI not found — after installing Claude Code, paste: "+fallback))
		say("[3/5] Claude Code", "claude CLI not found — after installing Claude Code, paste:\n      %s", fallback)
	default:
		registered := false
		if _, err := runner.Run(claudePath, "mcp", "get", "basic-memory"); err == nil {
			registered = true // probe exit code: 0 means already registered
		}
		if registered {
			steps = append(steps, record("claude-code", "skip", "basic-memory already registered"))
			say("[3/5] Claude Code", "basic-memory already registered — skipping")
		} else {
			addArgs := append([]string{"mcp", "add", "basic-memory", "--"}, uvtool.ServerArgv()...)
			if o2, err := runner.Run(claudePath, addArgs...); err != nil {
				detail := firstLine(o2)
				return append(steps, record("claude-code", "fail", detail)), fmt.Errorf("claude mcp add: %w: %s", err, detail)
			}
			steps = append(steps, record("claude-code", "ok", "registered: "+uvtool.ServerCommand()))
			say("[3/5] Claude Code", "registered. check with: claude mcp list")
		}
	}

	// [4/5] Remaining clients — pointers to configs/ templates (parity with
	// install.sh), plus the Claude Code plugin add-on commands.
	steps = append(steps, record("clients", "ok", "paste-ready templates: configs/ (claude-desktop, cursor, codex, vscode, chatgpt)"))
	steps = append(steps, record("plugin-add-on", "ok", strings.Join(pluginAddOnCommands, "; ")))
	if human {
		say("[4/5] Remaining clients", "paste-ready templates live in configs/ (claude-desktop, cursor, codex, vscode, chatgpt)")
		for _, c := range pluginAddOnCommands {
			fmt.Fprintf(out, "    plugin add-on: %s\n", c)
		}
	}

	// Best-effort state record for `brainbag version` (the upgrade
	// manager's state file); never fails the install.
	o.recordBasicMemoryVersion(ctx, runner)

	return steps, nil
}

// recordBasicMemoryVersion detects the installed basic-memory version and
// records it in the brainbag state file. Detection is best-effort: any
// failure just leaves the previous state alone.
func (o *options) recordBasicMemoryVersion(ctx context.Context, runner interface {
	Run(name string, args ...string) (string, error)
}) {
	bin, err := uvtool.Locate("bm")
	if err != nil {
		return
	}
	out, err := runner.Run(bin, "--version")
	if err != nil {
		return
	}
	v := parseBasicMemoryVersion(out)
	if v == "" {
		return
	}
	if st, err := state.Load(); err == nil {
		st.BasicMemoryVersion = v
		_ = state.Save(st) // observability only — install must not fail here
	}
}

// parseBasicMemoryVersion extracts a version token from `bm --version`
// output ("basic-memory 0.23.2" or "0.23.2").
func parseBasicMemoryVersion(out string) string {
	for _, field := range strings.Fields(out) {
		if len(field) > 0 && field[0] >= '0' && field[0] <= '9' {
			return field
		}
	}
	return ""
}

// uvToolHasBasicMemory mirrors install.sh's `uv tool list | grep '^basic-memory'`.
func uvToolHasBasicMemory(listing string) bool {
	for _, line := range strings.Split(listing, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "basic-memory") {
			return true
		}
	}
	return false
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	return s
}
