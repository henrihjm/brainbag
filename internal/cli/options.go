// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli

import (
	"github.com/henrihjm/brainbag/internal/channel"
	"github.com/henrihjm/brainbag/internal/smoke"
)

// options carries the external touchpoints commands use. Production builds
// leave everything nil and get real clients; tests inject fakes or
// httptest-backed clients through the Option accessors.
type options struct {
	releaseSource channel.ReleaseSource
	spawner       smoke.Spawner
}

// Option customizes the root command's dependencies.
type Option func(*options)

// WithReleaseSource replaces the GitHub Releases source (changelog reads
// it; upgrade/rollback in later PRs will too).
func WithReleaseSource(rs channel.ReleaseSource) Option {
	return func(o *options) { o.releaseSource = rs }
}

// WithSpawner replaces the subprocess spawner the smoke command uses to
// launch the MCP server (tests inject an in-process fake).
func WithSpawner(s smoke.Spawner) Option {
	return func(o *options) { o.spawner = s }
}

// releaseSourceOrReal returns the injected source, or the real GitHub
// client for this repository.
func (o *options) releaseSourceOrReal() channel.ReleaseSource {
	if o.releaseSource != nil {
		return o.releaseSource
	}
	return channel.NewGitHubClient(channel.DefaultRepoOwner, channel.DefaultRepoName)
}
