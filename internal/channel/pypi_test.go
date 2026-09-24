// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPyPILatestStable(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/pypi/basic-memory/json" {
			t.Errorf("unexpected path %q", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		fmt.Fprint(w, `{"info":{"version":"0.24.0","name":"basic-memory"},"releases":{}}`)
	}))
	defer srv.Close()

	c := NewPyPIClient()
	c.BaseURL = srv.URL

	v, err := c.LatestStable(context.Background(), "basic-memory")
	if err != nil {
		t.Fatalf("LatestStable: %v", err)
	}
	if v != "0.24.0" {
		t.Errorf("LatestStable = %q, want 0.24.0", v)
	}
}

func TestPyPIMissingVersionErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"info":{}}`)
	}))
	defer srv.Close()

	c := NewPyPIClient()
	c.BaseURL = srv.URL

	if _, err := c.LatestStable(context.Background(), "basic-memory"); err == nil {
		t.Error("LatestStable must error when PyPI returns no version")
	}
}

func TestPyPINon200Errors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
		fmt.Fprint(w, "upstream down")
	}))
	defer srv.Close()

	c := NewPyPIClient()
	c.BaseURL = srv.URL

	if _, err := c.LatestStable(context.Background(), "basic-memory"); err == nil {
		t.Error("LatestStable must error on a non-200")
	}
}
