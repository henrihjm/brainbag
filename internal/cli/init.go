// init.go — `brainbag init`, the port of install.sh step [5/5] plus the
// store bootstrap: ensure the store directory exists, seed about-me.md when
// missing, and smoke-check the uv lane with a first `bm status` (spec
// command map). Idempotent: an existing note and a live store both skip.
package cli

import (
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/henrihjm/brainbag/internal/store"
	"github.com/spf13/cobra"
)

// aboutMeTemplate is the seed note init writes. A few lines is enough
// (install.sh step [5/5] wording): who you are, current projects,
// preferences.
const aboutMeTemplate = `# about-me

- Who I am: (role, focus, what you want recalled later)
- Current projects:
  - [[example-project]] — one-line status
- Preferences:
  - (how you like answers: terse, cited, bullet-first)
`

func newInitCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "init",
		Short: "Bootstrap the store: create it, seed about-me.md, smoke-check basic-memory",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			out := cmd.OutOrStdout()
			human := !jsonFlag(cmd)

			var steps []map[string]any
			step := func(name, status string, detail any) {
				steps = append(steps, map[string]any{"name": name, "status": status, "detail": detail})
			}

			// Store directory — BASIC_MEMORY_HOME aware.
			root, err := store.Root()
			if err != nil {
				return failJSON(cmd, "store_root", err, "set BASIC_MEMORY_HOME to a writable directory")
			}
			if err := os.MkdirAll(root, 0o755); err != nil {
				return failJSON(cmd, "store_dir", err, "create the directory manually or fix permissions")
			}
			step("store", "ok", root)
			if human {
				fmt.Fprintf(out, "==> store ready at %s\n", root)
			}

			// Seed about-me.md when missing (idempotent: existing note wins).
			notePath := filepath.Join(root, "about-me.md")
			if _, err := os.Stat(notePath); err == nil {
				step("about-me", "skip", notePath+" already exists")
				if human {
					fmt.Fprintf(out, "==> about-me.md already exists — skipping\n")
				}
			} else if err := os.WriteFile(notePath, []byte(aboutMeTemplate), 0o644); err != nil {
				return failJSON(cmd, "seed_failed", err, "check the store directory is writable")
			} else {
				step("about-me", "ok", notePath)
				if human {
					fmt.Fprintf(out, "==> seeded %s — a few lines is enough\n", notePath)
				}
			}

			// Attempt to register the default project. Upstream REFUSES
			// re-adds ("Project 'main' already exists") even when the
			// database has no row — the auto-created config always lists
			// main — so an add error is the expected fresh-config case,
			// not a failure. The authoritative check is the status smoke
			// test below.
			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			if _, err := bmcli.ProjectAdd(cmd.Context(), "main", root); err != nil {
				step("project", "skip", "already registered (upstream refuses re-add)")
				if human {
					fmt.Fprintf(out, "==> project main already registered — skipping\n")
				}
			} else {
				step("project", "ok", "main -> "+root)
				if human {
					fmt.Fprintf(out, "==> registered project main -> %s\n", root)
				}
			}

			// Smoke check: the uv lane must answer `bm status`. On a first
			// run the database has no project row yet — verified live: no
			// pure-CLI command creates it (`status --wait` and interactive
			// `reset` do not) — but the stdio MCP server's startup lifespan
			// does, in seconds. Bootstrap once, then re-check.
			if _, err := bmcli.StatusJSON(cmd.Context()); err != nil {
				if human {
					fmt.Fprintf(out, "==> first run: initializing the store via the basic-memory server (a few seconds)…\n")
				}
				if err := bmcli.BootstrapStore(cmd.Context(), 90*time.Second); err != nil {
					return failJSON(cmd, "smoke_failed", err, "the uv lane could not answer `bm status` — run `brainbag install` and retry")
				}
			}
			step("smoke", "ok", "bm status answered")

			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "init", Data: map[string]any{"steps": steps}})
			}
			fmt.Fprintf(out, "==> basic-memory answered status — the store is live\n")
			fmt.Fprintf(out, `    Capture your first note:
      brainbag capture "..." --title "first note"

    Then verify the loop (ask runs an agent CLI over the store; --no-delegate
    prints the composed context instead):
      brainbag ask "what do you know about me?" --no-delegate
`)
			return nil
		},
	}
	addJSONFlag(cmd)
	return cmd
}
