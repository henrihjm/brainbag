package cli

import (
	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/channel"
	"github.com/henrihjm/brainbag/internal/wiring"
)

// options carries the external touchpoints commands use. Production builds
// leave everything nil and get real clients; tests inject fakes or
// httptest-backed clients through the Option accessors.
type options struct {
	releaseSource channel.ReleaseSource
	runner        wiring.CommandRunner
	bmCLI         *bm.CLI
	agentRun      agentRunner
}

// Option customizes the root command's dependencies.
type Option func(*options)

// WithReleaseSource replaces the GitHub Releases source (changelog reads
// it; upgrade/rollback in later PRs will too).
func WithReleaseSource(rs channel.ReleaseSource) Option {
	return func(o *options) { o.releaseSource = rs }
}

// WithCommandRunner replaces the exec runner behind the installer and
// wiring steps (tests inject fakes or PATH-stub scripts).
func WithCommandRunner(r wiring.CommandRunner) Option {
	return func(o *options) { o.runner = r }
}

// WithBasicMemoryCLI replaces the resolved basic-memory CLI wrapper (tests
// inject bm.CLI{Bin: "bm", Run: fakeRun}).
func WithBasicMemoryCLI(c *bm.CLI) Option {
	return func(o *options) { o.bmCLI = c }
}

// WithAgentRunner replaces the one-shot agent subprocess behind `ask`
// (tests inject a fake so no agent CLI needs to exist).
func WithAgentRunner(r agentRunner) Option {
	return func(o *options) { o.agentRun = r }
}

// agentRunOrReal returns the injected agent runner, or the real subprocess
// runner.
func (o *options) agentRunOrReal() agentRunner {
	if o.agentRun != nil {
		return o.agentRun
	}
	return runAgentProcess
}

// runnerOrReal returns the injected exec runner, or the real one.
func (o *options) runnerOrReal() wiring.CommandRunner {
	if o.runner != nil {
		return o.runner
	}
	return wiring.RealRunner()
}

// bmCLIOrReal returns the injected basic-memory CLI, or resolves the real
// binary (bm, falling back to basic-memory).
func (o *options) bmCLIOrReal() (*bm.CLI, error) {
	if o.bmCLI != nil {
		return o.bmCLI, nil
	}
	return bm.NewCLI()
}

// releaseSourceOrReal returns the injected source, or the real GitHub
// client for this repository.
func (o *options) releaseSourceOrReal() channel.ReleaseSource {
	if o.releaseSource != nil {
		return o.releaseSource
	}
	return channel.NewGitHubClient(channel.DefaultRepoOwner, channel.DefaultRepoName)
}
