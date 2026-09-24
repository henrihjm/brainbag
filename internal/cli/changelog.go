// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli

import (
	"fmt"
	"strings"

	"github.com/spf13/cobra"

	"github.com/henrihjm/brainbag/internal/channel"
	"github.com/henrihjm/brainbag/internal/state"
)

// devVersion is the version marker of builds without ldflags injection
// (cmd/brainbag/main.go) — which is what installer.sh produces, so the
// running binary's provenance is unknown.
const devVersion = "dev"

// unversionedNotice is printed when the running binary has no injected
// version (spec: `brainbag changelog` — "Notes 'installed from installer.sh,
// version unknown' when the binary has no injected version").
const unversionedNotice = "note: installed from installer.sh, version unknown"

// defaultChangelogLimit caps the release list when --limit is not passed.
const defaultChangelogLimit = 5

// newChangelogCommand prints the newest release notes for the current
// channel (spec command table, `brainbag changelog`): stable sees only
// stable releases, edge sees prereleases too. An unversioned binary still
// lists the notes, preceded by the unversioned-notice.
func newChangelogCommand(version string, o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "changelog",
		Short: "Print the newest release notes for the current channel",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			limit, err := cmd.Flags().GetInt("limit")
			if err != nil {
				return err
			}
			if limit < 1 {
				return fmt.Errorf("--limit must be at least 1, got %d", limit)
			}

			st, err := state.Load()
			if err != nil {
				return err
			}
			releases, err := o.releaseSourceOrReal().ListReleases(cmd.Context())
			if err != nil {
				return fmt.Errorf("list releases: %w", err)
			}

			out := cmd.OutOrStdout()
			if version == devVersion {
				fmt.Fprintln(out, unversionedNotice)
			}

			visible := channel.FilterChannel(releases, st.Channel)
			channel.SortNewestFirst(visible)
			if len(visible) > limit {
				visible = visible[:limit]
			}
			if len(visible) == 0 {
				fmt.Fprintf(out, "no releases on channel %q yet\n", st.Channel)
				return nil
			}
			for _, r := range visible {
				fmt.Fprint(out, renderRelease(r))
			}
			return nil
		},
	}
	cmd.Flags().Int("limit", defaultChangelogLimit, "number of releases to show")
	return cmd
}

// renderRelease formats one release as a heading plus its notes body:
//
//	## v0.2.0 — Next release (2026-09-24)
//	<notes>
//
// An empty body renders "(no release notes)"; a missing publish date
// renders without one.
func renderRelease(r channel.Release) string {
	var b strings.Builder
	title := r.TagName
	if r.Name != "" && r.Name != r.TagName {
		title = fmt.Sprintf("%s — %s", r.TagName, r.Name)
	}
	if r.PublishedAt != nil {
		title = fmt.Sprintf("%s (%s)", title, r.PublishedAt.UTC().Format("2006-01-02"))
	}
	fmt.Fprintf(&b, "## %s\n", title)

	body := strings.TrimSpace(r.Body)
	if body == "" {
		body = "(no release notes)"
	}
	b.WriteString(body)
	b.WriteString("\n\n")
	return b.String()
}
