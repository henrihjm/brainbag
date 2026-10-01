// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"reflect"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/state"
)

// releaseFixture is a release list exercising every filter dimension: an
// -rc.1 flagged as prerelease, a mis-flagged -rc.2 (flag false but semver
// pre-release suffix present), a draft, a non-semver tag, and two stables.
func releaseFixture() []Release {
	pub := time.Date(2026, 9, 20, 0, 0, 0, 0, time.UTC)
	return []Release{
		{TagName: "v0.3.0-rc.1", Name: "v0.3.0-rc.1", Prerelease: true, PublishedAt: &pub},
		{TagName: "v0.2.0", Name: "v0.2.0", PublishedAt: &pub},
		{TagName: "v0.5.0-rc.2", Name: "v0.5.0-rc.2", PublishedAt: &pub}, // prerelease flag missing, suffix present
		{TagName: "nightly-2026", Name: "nightly", PublishedAt: &pub},
		{TagName: "v0.4.0", Name: "v0.4.0", Draft: true, PublishedAt: &pub},
		{TagName: "v0.1.0", Name: "v0.1.0", PublishedAt: &pub},
	}
}

func TestCompareTags(t *testing.T) {
	tests := []struct {
		a, b string
		want int // sign of compareTags(a, b)
	}{
		{"v0.1.0", "v0.2.0", -1},
		{"v0.2.0", "v0.1.0", 1},
		{"v0.1.0", "v0.1.0", 0},
		{"0.1.0", "v0.1.0", 0},        // v-prefix normalization
		{"v0.3.0-rc.1", "v0.3.0", -1}, // pre-release sorts before its final
		{"v0.3.0-rc.1", "v0.3.0-rc.2", -1},
		{"v0.10.0", "v0.9.0", 1}, // numeric, not lexicographic
		{"v1.0.0", "v0.9.9", 1},
	}
	for _, tt := range tests {
		got := compareTags(tt.a, tt.b)
		sign := 0
		if got < 0 {
			sign = -1
		} else if got > 0 {
			sign = 1
		}
		if sign != tt.want {
			t.Errorf("compareTags(%q, %q) sign = %d, want %d", tt.a, tt.b, sign, tt.want)
		}
	}
}

func TestIsValidSemverTag(t *testing.T) {
	tests := []struct {
		tag  string
		want bool
	}{
		{"v0.1.0", true},
		{"0.1.0", true},
		{"v0.1.0-rc.1", true},
		{"v0.1.0+build.5", true},
		{"nightly", false},
		{"release-2026", false},
		{"", false},
	}
	for _, tt := range tests {
		if got := isValidSemverTag(tt.tag); got != tt.want {
			t.Errorf("isValidSemverTag(%q) = %v, want %v", tt.tag, got, tt.want)
		}
	}
}

func TestIsPrereleaseTag(t *testing.T) {
	tests := []struct {
		tag  string
		want bool
	}{
		{"v0.3.0-rc.1", true},
		{"0.3.0-beta.2", true},
		{"v0.3.0", false},
		{"v0.3.0+build", false}, // build metadata is not a pre-release
		{"0.3.0", false},
	}
	for _, tt := range tests {
		if got := isPrereleaseTag(tt.tag); got != tt.want {
			t.Errorf("isPrereleaseTag(%q) = %v, want %v", tt.tag, got, tt.want)
		}
	}
}

func TestFilterChannelStableSkipsPrereleases(t *testing.T) {
	fixture := releaseFixture()

	got := FilterChannel(fixture, state.ChannelStable)
	var tags []string
	for _, r := range got {
		tags = append(tags, r.TagName)
	}
	want := []string{"v0.2.0", "v0.1.0"}
	if !reflect.DeepEqual(tags, want) {
		t.Errorf("FilterChannel(stable) = %v, want %v — a pre-release (flag or suffix) must never land in stable", tags, want)
	}

	// FilterChannel must not reorder the caller's slice.
	if fixture[0].TagName != "v0.3.0-rc.1" {
		t.Errorf("FilterChannel reordered its input: fixture[0] = %q", fixture[0].TagName)
	}
}

func TestFilterChannelEdgeTakesPrereleases(t *testing.T) {
	got := FilterChannel(releaseFixture(), state.ChannelEdge)
	var tags []string
	for _, r := range got {
		tags = append(tags, r.TagName)
	}
	want := []string{"v0.3.0-rc.1", "v0.2.0", "v0.5.0-rc.2", "v0.1.0"} // input order — sorting is SortNewestFirst's job
	if !reflect.DeepEqual(tags, want) {
		t.Errorf("FilterChannel(edge) = %v, want %v (input order, drafts and non-semver excluded)", tags, want)
	}
}

func TestFilterChannelUnknownChannel(t *testing.T) {
	// Only stable/edge are channels; anything else behaves like stable
	// (conservative: no prereleases) — and Resolve rejects the name anyway.
	got := FilterChannel(releaseFixture(), "nightly")
	if len(got) != 2 {
		t.Errorf("FilterChannel(unknown) len = %d, want 2", len(got))
	}
}

func TestSortNewestFirst(t *testing.T) {
	releases := FilterChannel(releaseFixture(), state.ChannelEdge)
	SortNewestFirst(releases)

	var tags []string
	for _, r := range releases {
		tags = append(tags, r.TagName)
	}
	want := []string{"v0.5.0-rc.2", "v0.3.0-rc.1", "v0.2.0", "v0.1.0"}
	if !reflect.DeepEqual(tags, want) {
		t.Errorf("SortNewestFirst = %v, want %v", tags, want)
	}
}

func TestLatestOnChannel(t *testing.T) {
	releases := releaseFixture()

	stable, err := LatestOnChannel(releases, state.ChannelStable)
	if err != nil {
		t.Fatalf("LatestOnChannel(stable): %v", err)
	}
	if stable.TagName != "v0.2.0" {
		t.Errorf("LatestOnChannel(stable) = %q, want v0.2.0", stable.TagName)
	}

	edge, err := LatestOnChannel(releases, state.ChannelEdge)
	if err != nil {
		t.Fatalf("LatestOnChannel(edge): %v", err)
	}
	if edge.TagName != "v0.5.0-rc.2" {
		t.Errorf("LatestOnChannel(edge) = %q, want v0.5.0-rc.2", edge.TagName)
	}
}

func TestLatestOnChannelEmptyErrors(t *testing.T) {
	if _, err := LatestOnChannel(nil, state.ChannelStable); err == nil {
		t.Error("LatestOnChannel with no releases must error, got nil")
	}
}
