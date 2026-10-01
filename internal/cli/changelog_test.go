// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/channel"
	"github.com/henrihjm/brainbag/internal/cli"
	"github.com/henrihjm/brainbag/internal/state"
)

// fakeReleases is an in-memory ReleaseSource the changelog tests inject.
type fakeReleases struct {
	releases []channel.Release
	err      error
}

func (f *fakeReleases) ListReleases(ctx context.Context) ([]channel.Release, error) {
	return f.releases, f.err
}

// withFakeReleases injects the default fixture (or the given releases) as
// the changelog's release source.
func withFakeReleases(t *testing.T, releases ...channel.Release) []cli.Option {
	t.Helper()
	if len(releases) == 0 {
		releases = changelogFixture()
	}
	return []cli.Option{cli.WithReleaseSource(&fakeReleases{releases: releases})}
}

// changelogFixture covers the interesting cases: a prerelease, stables with
// names/bodies/dates, a draft, a non-semver tag, and a missing publish date.
func changelogFixture() []channel.Release {
	t1 := time.Date(2026, 9, 20, 12, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 9, 18, 12, 0, 0, 0, time.UTC)
	return []channel.Release{
		{TagName: "v0.3.0-rc.1", Name: "v0.3.0-rc.1", Body: "Release candidate notes.", Prerelease: true, PublishedAt: &t1},
		{TagName: "v0.2.0", Name: "Second release", Body: "Added channels.\nFixed rollback.", PublishedAt: &t1},
		{TagName: "v0.1.0", Name: "v0.1.0", Body: "", PublishedAt: &t2}, // empty notes
		{TagName: "v0.0.9", Name: "v0.0.9", Body: "Patch.", PublishedAt: nil},
		{TagName: "v0.4.0", Name: "v0.4.0", Body: "Draft.", Draft: true},
		{TagName: "nightly-2026", Name: "nightly", Body: "Non-semver."},
	}
}

func TestChangelogRendersStableNewestFirst(t *testing.T) {
	isolateConfig(t) // default channel: stable

	out, err := runCLIWith(t, "v0.2.0", withFakeReleases(t), "changelog")
	if err != nil {
		t.Fatalf("changelog: %v", err)
	}

	if strings.Contains(out, unversionedMarker()) {
		t.Errorf("versioned binary must not print the unversioned notice, got:\n%s", out)
	}
	if strings.Contains(out, "v0.3.0-rc.1") {
		t.Errorf("stable changelog must skip prereleases, got:\n%s", out)
	}
	if strings.Contains(out, "v0.4.0") || strings.Contains(out, "nightly") {
		t.Errorf("changelog must skip drafts and non-semver tags, got:\n%s", out)
	}
	// Newest first: v0.2.0 before v0.1.0.
	i20 := strings.Index(out, "## v0.2.0 — Second release (2026-09-20)")
	i10 := strings.Index(out, "## v0.1.0 (2026-09-18)")
	if i20 == -1 || i10 == -1 || i20 > i10 {
		t.Errorf("changelog order wrong (v0.2.0 must precede v0.1.0), got:\n%s", out)
	}
	// Empty notes get a placeholder.
	if !strings.Contains(out, "(no release notes)") {
		t.Errorf("empty release body must render the placeholder, got:\n%s", out)
	}
}

func TestChangelogEdgeIncludesPrerelease(t *testing.T) {
	isolateConfig(t)
	if err := state.Save(state.State{Channel: state.ChannelEdge}); err != nil {
		t.Fatalf("Save(): %v", err)
	}

	out, err := runCLIWith(t, "v0.2.0", withFakeReleases(t), "changelog")
	if err != nil {
		t.Fatalf("changelog: %v", err)
	}
	if !strings.Contains(out, "## v0.3.0-rc.1 (2026-09-20)") {
		t.Errorf("edge changelog must include the prerelease, got:\n%s", out)
	}
}

func TestChangelogLimitDefaultFive(t *testing.T) {
	isolateConfig(t)

	releases := changelogFixture()
	for i := 0; i < 6; i++ { // six more visible stables → default limit 5 shows five
		releases = append(releases, channel.Release{TagName: "v0.0." + string(rune('0'+i))})
	}

	out, err := runCLIWith(t, "v0.2.0", withFakeReleases(t, releases...), "changelog")
	if err != nil {
		t.Fatalf("changelog: %v", err)
	}
	if got := strings.Count(out, "## v"); got != 5 {
		t.Errorf("default limit must cap at 5 releases, got %d:\n%s", got, out)
	}
}

func TestChangelogLimitFlag(t *testing.T) {
	isolateConfig(t)

	out, err := runCLIWith(t, "v0.2.0", withFakeReleases(t), "changelog", "--limit", "1")
	if err != nil {
		t.Fatalf("changelog --limit 1: %v", err)
	}
	if !strings.Contains(out, "## v0.2.0") {
		t.Errorf("--limit 1 must show only the newest release, got:\n%s", out)
	}
	if strings.Contains(out, "## v0.1.0") {
		t.Errorf("--limit 1 must truncate the older releases, got:\n%s", out)
	}
}

func TestChangelogRejectsZeroLimit(t *testing.T) {
	isolateConfig(t)

	if _, err := runCLIWith(t, "v0.2.0", withFakeReleases(t), "changelog", "--limit", "0"); err == nil {
		t.Error("--limit 0 must be rejected")
	}
}

func TestChangelogUnversionedFallback(t *testing.T) {
	isolateConfig(t)

	// A "dev" binary is the installer.sh case: no injected version. The
	// notice prints, and the changelog still lists.
	out, err := runCLIWith(t, "dev", withFakeReleases(t), "changelog")
	if err != nil {
		t.Fatalf("changelog: %v", err)
	}
	if !strings.Contains(out, "installed from installer.sh, version unknown") {
		t.Errorf("unversioned binary must print the installer.sh notice, got:\n%s", out)
	}
	if !strings.Contains(out, "## v0.2.0") {
		t.Errorf("unversioned binary must still list release notes, got:\n%s", out)
	}
}

func TestChangelogEmptyChannelIsNotAnError(t *testing.T) {
	isolateConfig(t)

	rs := &fakeReleases{releases: []channel.Release{ // only a prerelease — invisible on stable
		{TagName: "v0.3.0-rc.1", Prerelease: true},
	}}
	out, err := runCLIWith(t, "v0.2.0", []cli.Option{cli.WithReleaseSource(rs)}, "changelog")
	if err != nil {
		t.Fatalf("changelog: %v", err)
	}
	if !strings.Contains(out, `no releases on channel "stable"`) {
		t.Errorf("empty channel must print a friendly message, got:\n%s", out)
	}
}

func TestChangelogSourceErrorSurfaces(t *testing.T) {
	isolateConfig(t)

	rs := &fakeReleases{err: errors.New("github down")}
	if _, err := runCLIWith(t, "v0.2.0", []cli.Option{cli.WithReleaseSource(rs)}, "changelog"); err == nil {
		t.Error("a failing release source must surface as a command error")
	}
}

// unversionedMarker mirrors the cli package's unversioned notice without
// importing the unexported constant.
func unversionedMarker() string { return "installed from installer.sh" }
