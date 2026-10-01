// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Package channel resolves which brainbag release and which basic-memory
// version a channel targets (spec: "Channels — one preference, stored in
// brainbag's own state"):
//
//	stable: latest release EXCLUDING prereleases + basic-memory pinned at the
//	        binary's tested constant (DefaultBasicMemoryVersion)
//	edge:   latest release INCLUDING prereleases + latest PyPI stable
//	        basic-memory
//
// GitHub Releases and PyPI are consumed as plain JSON over net/http — no
// heavyweight SDK — and both sources sit behind small interfaces so tests
// inject httptest servers or fakes (spec: "An injected CommandRunner
// interface makes every exec/HTTP touchpoint mockable").
package channel

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/henrihjm/brainbag/internal/state"
)

// DefaultBasicMemoryVersion is the basic-memory release brainbag is tested
// against; the stable channel pins basic-memory here (spec channel table —
// initially 0.23.2, the release validated by the installer spike).
const DefaultBasicMemoryVersion = "0.23.2"

// Sources for Resolution.BasicMemorySource — why a basic-memory version is
// what it is.
const (
	SourcePinned   = "pinned"   // stable's tested constant
	SourcePyPI     = "pypi"     // edge follows latest PyPI stable
	SourceOverride = "override" // an explicit --basic-memory override
)

// Release is the slice of a GitHub release the CLI needs. PublishedAt is a
// pointer because freshly-created releases publish as null.
type Release struct {
	TagName     string     `json:"tag_name"`
	Name        string     `json:"name"`
	Body        string     `json:"body"` // release notes
	Draft       bool       `json:"draft"`
	Prerelease  bool       `json:"prerelease"`
	PublishedAt *time.Time `json:"published_at"`
	HTMLURL     string     `json:"html_url"`
}

// ReleaseSource lists the published releases of the brainbag repository.
type ReleaseSource interface {
	ListReleases(ctx context.Context) ([]Release, error)
}

// PyPISource reports the latest stable version of a package on PyPI.
type PyPISource interface {
	LatestStable(ctx context.Context, pkg string) (string, error)
}

// Resolution is what an upgrade pass would install: the channel's target
// brainbag release and the basic-memory version to pin.
type Resolution struct {
	Channel            string
	BrainbagVersion    string // the release tag, e.g. "v0.2.0"
	BrainbagPrerelease bool
	BasicMemoryVersion string
	// BasicMemorySource records why the version is what it is: SourcePinned,
	// SourcePyPI, or SourceOverride.
	BasicMemorySource string
}

// Resolve picks the channel's targets. basicMemoryOverride, when non-empty,
// wins over every channel rule (the --basic-memory flag); stable pins
// basic-memory at DefaultBasicMemoryVersion; edge follows latest PyPI
// stable. Sources are injected so tests run against fakes or httptest.
func Resolve(ctx context.Context, rs ReleaseSource, ps PyPISource, ch, basicMemoryOverride string) (Resolution, error) {
	switch ch {
	case state.ChannelStable, state.ChannelEdge:
	default:
		return Resolution{}, fmt.Errorf("unknown channel %q (want %q or %q)", ch, state.ChannelStable, state.ChannelEdge)
	}

	releases, err := rs.ListReleases(ctx)
	if err != nil {
		return Resolution{}, fmt.Errorf("list releases: %w", err)
	}
	target, err := LatestOnChannel(releases, ch)
	if err != nil {
		return Resolution{}, err
	}

	bm, bmSource, err := resolveBasicMemory(ctx, ps, ch, basicMemoryOverride)
	if err != nil {
		return Resolution{}, err
	}

	return Resolution{
		Channel:         ch,
		BrainbagVersion: target.TagName,
		// The semver suffix is the truthful prerelease signal — the GitHub
		// flag can be missing on a mis-flagged rc (the releaseFixture case).
		BrainbagPrerelease: target.Prerelease || isPrereleaseTag(target.TagName),
		BasicMemoryVersion: bm,
		BasicMemorySource:  bmSource,
	}, nil
}

// resolveBasicMemory picks the basic-memory version: an explicit override
// wins, stable pins the tested constant, edge follows PyPI's latest stable.
func resolveBasicMemory(ctx context.Context, ps PyPISource, ch, override string) (version, source string, err error) {
	if override = strings.TrimSpace(override); override != "" {
		return override, SourceOverride, nil
	}
	if ch == state.ChannelStable {
		return DefaultBasicMemoryVersion, SourcePinned, nil
	}
	v, err := ps.LatestStable(ctx, "basic-memory")
	if err != nil {
		return "", "", fmt.Errorf("latest basic-memory on PyPI: %w", err)
	}
	return v, SourcePyPI, nil
}
