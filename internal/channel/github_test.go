// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// releaseJSON is a minimal GitHub release document for fixtures.
func releaseJSON(tag, body string, prerelease bool) string {
	return fmt.Sprintf(`{"tag_name": %q, "name": %q, "body": %q, "prerelease": %t, "published_at": "2026-09-20T12:00:00Z"}`, tag, tag, body, prerelease)
}

func TestListReleasesPaginatesUntilShortPage(t *testing.T) {
	seenPages := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/repos/henrihjm/brainbag/releases" {
			t.Errorf("unexpected path %q", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		seenPages = append(seenPages, r.URL.Query().Get("page"))
		switch r.URL.Query().Get("page") {
		case "1": // full page → the client must come back for page 2
			docs := make([]string, releasesPageSize)
			for i := range docs {
				docs[i] = releaseJSON(fmt.Sprintf("v0.%d.0", i+1), "", false)
			}
			fmt.Fprint(w, "["+strings.Join(docs, ",")+"]")
		default:
			fmt.Fprint(w, "["+releaseJSON("v1.0.0", "latest", false)+"]")
		}
	}))
	defer srv.Close()

	c := NewGitHubClient("henrihjm", "brainbag")
	c.BaseURL = srv.URL

	releases, err := c.ListReleases(context.Background())
	if err != nil {
		t.Fatalf("ListReleases: %v", err)
	}
	if len(releases) != releasesPageSize+1 {
		t.Errorf("ListReleases returned %d releases, want %d (both pages)", len(releases), releasesPageSize+1)
	}
	if len(seenPages) != 2 || seenPages[len(seenPages)-1] != "2" {
		t.Errorf("pagination visited pages %v, want [1 2]", seenPages)
	}
	if got := releases[len(releases)-1].TagName; got != "v1.0.0" {
		t.Errorf("last release = %q, want v1.0.0", got)
	}
}

func TestListReleasesSingleShortPage(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "["+releaseJSON("v0.1.0", "first", false)+","+releaseJSON("v0.2.0-rc.1", "rc", true)+"]")
	}))
	defer srv.Close()

	c := NewGitHubClient("henrihjm", "brainbag")
	c.BaseURL = srv.URL

	releases, err := c.ListReleases(context.Background())
	if err != nil {
		t.Fatalf("ListReleases: %v", err)
	}
	if len(releases) != 2 {
		t.Fatalf("got %d releases, want 2", len(releases))
	}
	if releases[0].TagName != "v0.1.0" || releases[0].Body != "first" {
		t.Errorf("releases[0] = %+v, want v0.1.0/first", releases[0])
	}
	if releases[1].TagName != "v0.2.0-rc.1" || !releases[1].Prerelease {
		t.Errorf("releases[1] = %+v, want v0.2.0-rc.1 prerelease", releases[1])
	}
}

func TestListReleasesNon200SurfacesStatusAndBody(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		fmt.Fprint(w, `{"message":"rate limited"}`)
	}))
	defer srv.Close()

	c := NewGitHubClient("henrihjm", "brainbag")
	c.BaseURL = srv.URL

	_, err := c.ListReleases(context.Background())
	if err == nil {
		t.Fatal("ListReleases must error on a non-200")
	}
	for _, want := range []string{"403", "rate limited"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error should carry %q, got: %v", want, err)
		}
	}
}

func TestListReleasesBadJSON(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "not json")
	}))
	defer srv.Close()

	c := NewGitHubClient("henrihjm", "brainbag")
	c.BaseURL = srv.URL

	if _, err := c.ListReleases(context.Background()); err == nil {
		t.Fatal("ListReleases must error on a non-JSON body")
	}
}
