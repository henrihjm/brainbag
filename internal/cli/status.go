// status.go — `brainbag status`: one-screen dashboard over upstream status
// JSON (native, lands verbatim in data), note counts, store git state (the
// sync engine's read-only Inspect), and client wiring summary (spec command
// map).
package cli

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"

	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/henrihjm/brainbag/internal/store"
	"github.com/spf13/cobra"
)

func newStatusCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "status",
		Short: "One-screen dashboard: basic-memory status, note count, store git state, client wiring",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			data := map[string]any{}

			// Upstream status JSON — native upstream JSON, verbatim in data.
			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			upstream, err := bmcli.StatusJSON(cmd.Context())
			if err != nil {
				return failJSON(cmd, "bm_status_failed", err, "the uv lane could not answer `bm status` — run `brainbag install`")
			}
			data["basic_memory"] = upstream

			// Note count and store git state (best-effort: a count or
			// inspection failure degrades the dashboard, it does not fail
			// the command).
			if root, err := store.Root(); err == nil {
				if n, err := store.CountNotes(root); err == nil {
					data["notes"] = n
				} else {
					data["notes_error"] = err.Error()
				}
			}
			if root, err := store.Root(); err == nil {
				if st, err := store.Inspect(cmd.Context(), root); err == nil {
					data["git"] = st
				} else {
					data["git_error"] = err.Error()
				}
			}

			// Client wiring summary: Claude Code registration probe plus
			// which per-client config files exist (configs/ table paths).
			data["clients"] = clientWiring(o)

			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "status", Data: data})
			}
			return printStatusHuman(cmd, data)
		},
	}
	addJSONFlag(cmd)
	return cmd
}

// clientWiring summarizes what is wired today: the Claude Code registration
// (probe exit code — the idempotence probe install.sh itself uses) and file
// existence for the file-based clients. ChatGPT has no on-disk wiring
// (cloud/tunnel connector per configs/chatgpt.md).
func clientWiring(o *options) map[string]any {
	clients := map[string]any{}
	if claudePath, err := exec.LookPath("claude"); err == nil {
		_, probeErr := o.runnerOrReal().Run(claudePath, "mcp", "get", "basic-memory")
		clients["claude_code"] = map[string]any{"registered": probeErr == nil}
	} else {
		clients["claude_code"] = map[string]any{"registered": false, "note": "claude CLI not found"}
	}

	files := map[string]string{
		"claude_desktop": claudeDesktopConfig(),
		"cursor":         homeJoin(".cursor", "mcp.json"),
		"codex":          homeJoin(".codex", "config.toml"),
		"vscode":         vscodeSettings(),
	}
	existing := map[string]bool{}
	for name, path := range files {
		existing[name] = path != "" && fileExists(path)
	}
	clients["config_files"] = existing
	return clients
}

func printStatusHuman(cmd *cobra.Command, data map[string]any) error {
	out := cmd.OutOrStdout()
	if raw, ok := data["basic_memory"].(json.RawMessage); ok {
		fmt.Fprintf(out, "basic-memory: %s\n", string(raw))
	}
	if n, ok := data["notes"].(int); ok {
		fmt.Fprintf(out, "notes: %d\n", n)
	}
	if st, ok := data["git"].(store.RepoState); ok {
		if !st.IsRepo {
			fmt.Fprintf(out, "store git: not a repo yet — run `brainbag sync` to initialize\n")
		} else {
			fmt.Fprintf(out, "store git: branch %s, %d uncommitted, last %s\n", st.Branch, st.Dirty, st.LastCommit)
		}
	}
	if clients, ok := data["clients"].(map[string]any); ok {
		if cc, ok := clients["claude_code"].(map[string]any); ok {
			if registered, _ := cc["registered"].(bool); registered {
				fmt.Fprintf(out, "claude code: registered\n")
			} else {
				fmt.Fprintf(out, "claude code: not registered\n")
			}
		}
		if files, ok := clients["config_files"].(map[string]bool); ok {
			for _, name := range []string{"claude_desktop", "cursor", "codex", "vscode"} {
				if files[name] {
					fmt.Fprintf(out, "config: %s found\n", name)
				}
			}
		}
	}
	return nil
}

// homeJoin joins paths under $HOME ("" when HOME is unresolvable).
func homeJoin(elems ...string) string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(append([]string{home}, elems...)...)
}

// claudeDesktopConfig is the Claude Desktop config location per platform.
func claudeDesktopConfig() string {
	if runtime.GOOS == "darwin" {
		return homeJoin("Library", "Application Support", "Claude", "claude_desktop_config.json")
	}
	return homeJoin(".config", "Claude", "claude_desktop_config.json")
}

// vscodeSettings is the VS Code user settings location per platform (the
// "mcp" → "servers" key lives there per configs/vscode.md).
func vscodeSettings() string {
	if runtime.GOOS == "darwin" {
		return homeJoin("Library", "Application Support", "Code", "User", "settings.json")
	}
	return homeJoin(".config", "Code", "User", "settings.json")
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}
