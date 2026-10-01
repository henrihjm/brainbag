// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	// DefaultGitHubBaseURL is the production GitHub API endpoint.
	DefaultGitHubBaseURL = "https://api.github.com"

	// releasesPageSize is the per_page the releases listing asks for;
	// GitHub caps it at 100.
	releasesPageSize = 100

	// maxReleasePages bounds pagination so a misbehaving endpoint can
	// never loop forever (10 pages = 1000 releases).
	maxReleasePages = 10

	// maxErrorSnippet bounds how much of an error body surfaces in an
	// error message — enough to see GitHub's message, never a dump.
	maxErrorSnippet = 256
)

// DefaultRepoOwner and DefaultRepoName are the coordinates changelog and
// (in later PRs) upgrade resolve against — this repository.
const (
	DefaultRepoOwner = "henrihjm"
	DefaultRepoName  = "brainbag"
)

// GitHubClient lists releases from the GitHub Releases API — plain JSON
// over net/http, no SDK. The zero value is not usable; construct with
// NewGitHubClient and (in tests) point BaseURL at an httptest server.
type GitHubClient struct {
	Owner string
	Repo  string

	// BaseURL defaults to DefaultGitHubBaseURL.
	BaseURL string
	// HTTP defaults to a client with a 30s timeout.
	HTTP *http.Client
}

// NewGitHubClient returns a client for owner/repo with production defaults.
func NewGitHubClient(owner, repo string) *GitHubClient {
	return &GitHubClient{Owner: owner, Repo: repo}
}

// ListReleases fetches every published release, paginating per_page=100
// until a short page. Drafts never appear without push auth, so what comes
// back is what a user can see.
func (c *GitHubClient) ListReleases(ctx context.Context) ([]Release, error) {
	var all []Release
	for page := 1; page <= maxReleasePages; page++ {
		url := fmt.Sprintf("%s/repos/%s/%s/releases?per_page=%d&page=%d",
			c.baseURL(), c.Owner, c.Repo, releasesPageSize, page)
		var batch []Release
		if err := getJSON(ctx, c.http(), url, &batch); err != nil {
			return nil, err
		}
		all = append(all, batch...)
		if len(batch) < releasesPageSize {
			return all, nil
		}
	}
	return all, nil
}

func (c *GitHubClient) baseURL() string {
	if c.BaseURL != "" {
		return c.BaseURL
	}
	return DefaultGitHubBaseURL
}

func (c *GitHubClient) http() *http.Client {
	return httpClientOrDefault(c.HTTP)
}

// defaultHTTPClient bounds every real HTTP call: a hung GitHub or PyPI
// endpoint must not hang the CLI forever.
var defaultHTTPClient = &http.Client{Timeout: 30 * time.Second}

func httpClientOrDefault(c *http.Client) *http.Client {
	if c != nil {
		return c
	}
	return defaultHTTPClient
}

// getJSON does one GET and decodes the response into dst. Non-200s error
// with the status and a body snippet — GitHub's and PyPI's error bodies are
// the fastest path to diagnosing bad coordinates.
func getJSON(ctx context.Context, client *http.Client, url string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Accept", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("GET %s: %w", url, err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorSnippet))
		return fmt.Errorf("GET %s: unexpected status %d: %s", url, resp.StatusCode, string(body))
	}
	if err := json.NewDecoder(resp.Body).Decode(dst); err != nil {
		return fmt.Errorf("decode %s: %w", url, err)
	}
	return nil
}
