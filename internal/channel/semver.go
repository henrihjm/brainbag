// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"fmt"
	"sort"
	"strings"

	"golang.org/x/mod/semver"

	"github.com/henrihjm/brainbag/internal/state"
)

// normalizeSemver makes a release tag comparable: semver requires the
// v-prefix, but releases may tag without it ("0.23.2").
func normalizeSemver(tag string) string {
	if strings.HasPrefix(tag, "v") || strings.HasPrefix(tag, "V") {
		return tag
	}
	return "v" + tag
}

// isValidSemverTag reports whether a release tag is a comparable version.
// Tags like "nightly" or "release-2026" can never win channel resolution.
func isValidSemverTag(tag string) bool {
	return semver.IsValid(normalizeSemver(tag))
}

// compareTags orders two release tags by semver. A pre-release suffix sorts
// before the final version ("v0.3.0-rc.1" < "v0.3.0") — which is what makes
// stable skip an -rc.1 that edge takes.
func compareTags(a, b string) int {
	return semver.Compare(normalizeSemver(a), normalizeSemver(b))
}

// isPrereleaseTag reports whether a tag carries a semver pre-release
// suffix ("v0.3.0-rc.1"). Canonical keeps the pre-release but drops build
// metadata, so a "-" in the canonical form is exactly the pre-release.
func isPrereleaseTag(tag string) bool {
	return strings.Contains(semver.Canonical(normalizeSemver(tag)), "-")
}

// FilterChannel returns the releases visible on a channel. Drafts and
// non-semver tags never qualify. Stable additionally excludes prereleases —
// BOTH the GitHub prerelease flag and a semver pre-release suffix (-rc.1,
// -beta.2) count, so a mis-flagged rc can never land in stable; edge includes
// everything else. The result is a new slice; the input is not reordered.
func FilterChannel(releases []Release, ch string) []Release {
	includePrereleases := ch == state.ChannelEdge
	var visible []Release
	for _, r := range releases {
		if r.Draft || !isValidSemverTag(r.TagName) {
			continue
		}
		if !includePrereleases && (r.Prerelease || isPrereleaseTag(r.TagName)) {
			continue
		}
		visible = append(visible, r)
	}
	return visible
}

// SortNewestFirst orders releases by their tag's semver, newest first.
// Releases with equal tags keep their relative order.
func SortNewestFirst(releases []Release) {
	sort.SliceStable(releases, func(i, j int) bool {
		return compareTags(releases[i].TagName, releases[j].TagName) > 0
	})
}

// LatestOnChannel returns the newest release visible on a channel.
func LatestOnChannel(releases []Release, ch string) (Release, error) {
	visible := FilterChannel(releases, ch)
	if len(visible) == 0 {
		return Release{}, fmt.Errorf("no releases on channel %q", ch)
	}
	SortNewestFirst(visible)
	return visible[0], nil
}
