// doctor.go — `brainbag doctor`: the kit-aware health check. Kit checks
// (uv, basic-memory, store, project resolution, Claude Code registration +
// prerelease flag, PATH, semantic/reranker env sanity) then folds in
// upstream `bm doctor` (no JSON mode upstream in 0.23.2 — research
// art_ES2om7Ur §2.3). Exits non-zero when any check fails.
package cli

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/henrihjm/brainbag/internal/store"
	"github.com/henrihjm/brainbag/internal/uvtool"
	"github.com/spf13/cobra"
)

// doctorCheck is one reported check (--json data.checks[]).
type doctorCheck struct {
	Name   string `json:"name"`
	OK     bool   `json:"ok"`
	Skip   bool   `json:"skip,omitempty"`
	Detail string `json:"detail,omitempty"`
}

func newDoctorCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "doctor",
		Short: "Health-check the kit: uv, basic-memory, store, wiring, PATH, env",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			checks := o.runDoctor(cmd)
			failed := 0
			for _, c := range checks {
				if !c.OK && !c.Skip {
					failed++
				}
			}
			if jsonFlag(cmd) {
				if err := emit(cmd, jsonout.Envelope{OK: failed == 0, Command: "doctor", Data: map[string]any{"checks": checks}}); err != nil {
					return err
				}
				if failed > 0 {
					// The envelope on stdout already names every failing
					// check; silence Cobra so stdout stays the sole record.
					cmd.SilenceErrors = true
					return fmt.Errorf("%d check(s) failed", failed)
				}
				return nil
			}
			out := cmd.OutOrStdout()
			for _, c := range checks {
				mark := "✅"
				if c.Skip {
					mark = "➖"
				} else if !c.OK {
					mark = "❌"
				}
				line := fmt.Sprintf("%s %-14s %s", mark, c.Name, c.Detail)
				if c.Detail == "" {
					line = fmt.Sprintf("%s %-14s ok", mark, c.Name)
				}
				fmt.Fprintln(out, line)
			}
			if failed > 0 {
				return fmt.Errorf("%d check(s) failed — fix and re-run; install is idempotent", failed)
			}
			fmt.Fprintln(out, "all checks passed")
			return nil
		},
	}
	addJSONFlag(cmd)
	return cmd
}

// runDoctor runs every kit check. Checks that cannot run (e.g. no uv, so
// `uv tool list` is impossible) report skip — absent optional pieces are
// guidance, not failures.
func (o *options) runDoctor(cmd *cobra.Command) []doctorCheck {
	var checks []doctorCheck
	add := func(name string, ok, skip bool, detail string) {
		checks = append(checks, doctorCheck{Name: name, OK: ok, Skip: skip, Detail: detail})
	}

	// 1. uv present.
	uvPath, uvErr := uvtool.Locate("uv")
	if uvErr != nil {
		add("uv", false, false, "not found — run `brainbag install`")
	} else {
		add("uv", true, false, uvPath)
	}

	// 2. basic-memory in `uv tool list`.
	bmInstalled := false
	if uvErr == nil {
		runner := o.runnerOrReal()
		listing, err := runner.Run(uvPath, uvtool.UvToolListArgs()...)
		switch {
		case err != nil:
			add("basic-memory", false, false, "uv tool list failed: "+firstLine(listing))
		case uvToolHasBasicMemory(listing):
			bmInstalled = true
			add("basic-memory", true, false, "present in `uv tool list`")
		default:
			add("basic-memory", false, false, "not in `uv tool list` — run `brainbag install`")
		}
	} else {
		add("basic-memory", false, true, "skipped — uv not found")
	}

	// 3. store directory resolves and exists.
	root, err := store.Root()
	switch {
	case err != nil:
		add("store", false, false, err.Error())
	default:
		if _, statErr := os.Stat(root); statErr != nil {
			add("store", false, false, root+" missing — run `brainbag init`")
		} else {
			add("store", true, false, root)
		}
	}

	// 4. default project resolves (bm project list --json).
	bmcli, bmErr := o.bmCLIOrReal()
	switch {
	case bmErr != nil:
		add("project", false, true, "skipped — basic-memory not found")
	default:
		if _, err := bmcli.ProjectListJSON(cmd.Context()); err != nil {
			add("project", false, false, "bm project list failed: "+err.Error())
		} else {
			add("project", true, false, "default project resolves")
		}
	}

	// 5. Claude Code registered AND its command carries the prerelease flag.
	ok, skip, detail := o.claudeCodeCheck(cmd)
	add("claude-code", ok, skip, detail)

	// 6. ~/.local/bin on PATH — GUI clients launch without a shell profile,
	// so the registered bare `uvx` breaks when the dir is off PATH.
	if home, err := os.UserHomeDir(); err == nil {
		localBin := filepath.Join(home, ".local", "bin")
		if onPATH(localBin) {
			add("path", true, false, localBin+" on PATH")
		} else {
			add("path", false, false, localBin+" not on PATH — GUI clients cannot launch the registered bare `uvx`; add it to your PATH")
		}
	}

	// 7. semantic/reranker env sanity — mirrors upstream's fail-fast
	// validation (reranker requires semantic search on).
	ok, skip, detail = envSanity()
	add("env", ok, skip, detail)

	// 8. upstream doctor folded in (exit 0 = ok).
	switch {
	case bmErr != nil || !bmInstalled:
		add("bm-doctor", false, true, "skipped — basic-memory not installed")
	default:
		text, err := bmcli.DoctorText(cmd.Context())
		detail := firstLine(text)
		if len(detail) > 300 {
			detail = detail[:300] + "…"
		}
		if err != nil {
			add("bm-doctor", false, false, "upstream doctor failed: "+detail)
		} else {
			add("bm-doctor", true, false, detail)
		}
	}
	return checks
}

// claudeCodeCheck probes Claude Code wiring. Absent CLI → skip; registered
// without the prerelease flag → fail (the GUI-less launch would age out
// dependencies); unregistered → fail with the exact registration command.
func (o *options) claudeCodeCheck(cmd *cobra.Command) (bool, bool, string) {
	claudePath, err := exec.LookPath("claude")
	if err != nil {
		return false, true, "skipped — claude CLI not found (install prints the manual command)"
	}
	out, err := o.runnerOrReal().Run(claudePath, "mcp", "get", "basic-memory")
	if err != nil {
		return false, false, fmt.Sprintf("basic-memory not registered in Claude Code — run: claude mcp add basic-memory -- %s", uvtool.ServerCommand())
	}
	if !strings.Contains(out, uvtool.PrereleaseFlag) {
		return false, false, "registered but the command lacks --prerelease=allow — re-register with: claude mcp add basic-memory -- " + uvtool.ServerCommand()
	}
	return true, false, "registered with the prerelease flag"
}

// envSanity reports the semantic-search and reranker env state: reranker on
// without semantic search on is the one misconfiguration upstream
// fail-fasts on (config_models.py validation), so doctor flags it early.
func envSanity() (bool, bool, string) {
	reranker := envTrue("BASIC_MEMORY_RERANKER_ENABLED")
	semantic := envTrue("BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED")
	switch {
	case reranker && !semantic:
		return false, false, "BASIC_MEMORY_RERANKER_ENABLED=true requires BASIC_MEMORY_SEMANTIC_SEARCH_ENABLED=true"
	case semantic && reranker:
		return true, false, "semantic search + reranker enabled"
	case semantic:
		return true, false, "semantic search enabled (reranker off)"
	default:
		return true, false, "semantic search at upstream defaults (full-text fallback)"
	}
}

// envTrue parses a pydantic-style boolean env var (true/1/yes, any case).
func envTrue(name string) bool {
	switch strings.ToLower(os.Getenv(name)) {
	case "1", "true", "yes":
		return true
	default:
		return false
	}
}

func onPATH(dir string) bool {
	if runtime.GOOS == "windows" {
		return true // unsupported platform: never block the report on it
	}
	for _, p := range filepath.SplitList(os.Getenv("PATH")) {
		if p == dir {
			return true
		}
	}
	return false
}
