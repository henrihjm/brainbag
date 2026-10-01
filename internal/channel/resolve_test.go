// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeReleaseSource is an in-memory ReleaseSource.
type fakeReleaseSource struct {
	releases []Release
	err      error
}

func (f *fakeReleaseSource) ListReleases(ctx context.Context) ([]Release, error) {
	return f.releases, f.err
}

// fakePyPISource is an in-memory PyPISource; a non-nil err fails any call —
// useful for proving a code path never consults PyPI.
type fakePyPISource struct {
	version string
	err     error
}

func (f fakePyPISource) LatestStable(ctx context.Context, pkg string) (string, error) {
	return f.version, f.err
}

func TestResolveStablePinsBasicMemory(t *testing.T) {
	rs := &fakeReleaseSource{releases: releaseFixture()}
	// stable must never consult PyPI: a failing source would poison the
	// result if it did.
	ps := fakePyPISource{err: errors.New("must not be called")}

	res, err := Resolve(context.Background(), rs, ps, "stable", "")
	if err != nil {
		t.Fatalf("Resolve(stable): %v", err)
	}
	if res.BrainbagVersion != "v0.2.0" {
		t.Errorf("BrainbagVersion = %q, want v0.2.0", res.BrainbagVersion)
	}
	if res.BrainbagPrerelease {
		t.Error("BrainbagPrerelease = true, want false on stable")
	}
	if res.BasicMemoryVersion != DefaultBasicMemoryVersion {
		t.Errorf("BasicMemoryVersion = %q, want pinned %q", res.BasicMemoryVersion, DefaultBasicMemoryVersion)
	}
	if res.BasicMemorySource != SourcePinned {
		t.Errorf("BasicMemorySource = %q, want %q", res.BasicMemorySource, SourcePinned)
	}
}

func TestResolveEdgeTakesPrereleaseAndPyPI(t *testing.T) {
	rs := &fakeReleaseSource{releases: releaseFixture()}
	ps := fakePyPISource{version: "0.24.0"}

	res, err := Resolve(context.Background(), rs, ps, "edge", "")
	if err != nil {
		t.Fatalf("Resolve(edge): %v", err)
	}
	if res.BrainbagVersion != "v0.5.0-rc.2" {
		t.Errorf("BrainbagVersion = %q, want v0.5.0-rc.2", res.BrainbagVersion)
	}
	if !res.BrainbagPrerelease {
		t.Error("BrainbagPrerelease = false, want true on edge")
	}
	if res.BasicMemoryVersion != "0.24.0" {
		t.Errorf("BasicMemoryVersion = %q, want 0.24.0 from PyPI", res.BasicMemoryVersion)
	}
	if res.BasicMemorySource != SourcePyPI {
		t.Errorf("BasicMemorySource = %q, want %q", res.BasicMemorySource, SourcePyPI)
	}
}

func TestResolveOverrideWins(t *testing.T) {
	for _, ch := range []string{"stable", "edge"} {
		rs := &fakeReleaseSource{releases: releaseFixture()}
		ps := fakePyPISource{err: errors.New("must not be called")}

		res, err := Resolve(context.Background(), rs, ps, ch, " 0.23.1 ")
		if err != nil {
			t.Fatalf("Resolve(%s, override): %v", ch, err)
		}
		if res.BasicMemoryVersion != "0.23.1" {
			t.Errorf("BasicMemoryVersion = %q, want override 0.23.1", res.BasicMemoryVersion)
		}
		if res.BasicMemorySource != SourceOverride {
			t.Errorf("BasicMemorySource = %q, want %q", res.BasicMemorySource, SourceOverride)
		}
	}
}

func TestResolveUnknownChannelErrors(t *testing.T) {
	rs := &fakeReleaseSource{releases: releaseFixture()}
	ps := fakePyPISource{version: "0.24.0"}

	if _, err := Resolve(context.Background(), rs, ps, "nightly", ""); err == nil {
		t.Error("Resolve with an unknown channel must error")
	}
}

func TestResolveNoReleasesErrors(t *testing.T) {
	rs := &fakeReleaseSource{releases: nil}
	ps := fakePyPISource{version: "0.24.0"}

	if _, err := Resolve(context.Background(), rs, ps, "stable", ""); err == nil || !strings.Contains(err.Error(), "no releases") {
		t.Errorf("Resolve with no releases must error with a clear message, got: %v", err)
	}
}

func TestResolveSourceErrorPropagates(t *testing.T) {
	rs := &fakeReleaseSource{err: errors.New("github down")}
	ps := fakePyPISource{version: "0.24.0"}

	if _, err := Resolve(context.Background(), rs, ps, "edge", ""); err == nil || !strings.Contains(err.Error(), "list releases") {
		t.Errorf("source error must surface wrapped, got: %v", err)
	}
}

// The acceptance fixture: real GitHubClient and PyPIClient against
// httptest servers — stable skips the -rc.1, edge takes it.
func TestResolveStableSkipsPrereleaseHTTP(t *testing.T) {
	githubBody := "[" + strings.Join([]string{
		releaseJSON("v0.3.0-rc.1", "Release candidate.", true),
		releaseJSON("v0.2.0", "Stable release.", false),
		releaseJSON("v0.1.0", "First release.", false),
	}, ",") + "]"

	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, githubBody)
	}))
	defer gh.Close()
	pypi := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"info":{"version":"0.24.0"}}`)
	}))
	defer pypi.Close()

	gc := NewGitHubClient("henrihjm", "brainbag")
	gc.BaseURL = gh.URL
	pc := NewPyPIClient()
	pc.BaseURL = pypi.URL

	stable, err := Resolve(context.Background(), gc, pc, "stable", "")
	if err != nil {
		t.Fatalf("Resolve(stable): %v", err)
	}
	if stable.BrainbagVersion != "v0.2.0" {
		t.Errorf("stable BrainbagVersion = %q, want v0.2.0 (must skip v0.3.0-rc.1)", stable.BrainbagVersion)
	}
	if stable.BasicMemoryVersion != DefaultBasicMemoryVersion || stable.BasicMemorySource != SourcePinned {
		t.Errorf("stable basic-memory = %q/%q, want pinned %s/%s", stable.BasicMemoryVersion, stable.BasicMemorySource, DefaultBasicMemoryVersion, SourcePinned)
	}

	edge, err := Resolve(context.Background(), gc, pc, "edge", "")
	if err != nil {
		t.Fatalf("Resolve(edge): %v", err)
	}
	if edge.BrainbagVersion != "v0.3.0-rc.1" {
		t.Errorf("edge BrainbagVersion = %q, want v0.3.0-rc.1", edge.BrainbagVersion)
	}
	if edge.BasicMemoryVersion != "0.24.0" || edge.BasicMemorySource != SourcePyPI {
		t.Errorf("edge basic-memory = %q/%q, want 0.24.0/%s", edge.BasicMemoryVersion, edge.BasicMemorySource, SourcePyPI)
	}
}
