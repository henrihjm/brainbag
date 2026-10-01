// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package channel

import (
	"context"
	"fmt"
	"net/http"
)

// DefaultPyPIBaseURL is the production PyPI JSON API endpoint.
const DefaultPyPIBaseURL = "https://pypi.org"

// PyPIClient reads the PyPI JSON API (pypi.org/pypi/<pkg>/json). Its
// info.version is the latest stable release — pre-releases never surface
// there — which is exactly what the edge channel wants.
type PyPIClient struct {
	// BaseURL defaults to DefaultPyPIBaseURL; tests point it at httptest.
	BaseURL string
	// HTTP defaults to a client with a 30s timeout.
	HTTP *http.Client
}

// NewPyPIClient returns a client with production defaults.
func NewPyPIClient() *PyPIClient { return &PyPIClient{} }

// pypiDocument is the slice of PyPI's JSON document the client needs.
type pypiDocument struct {
	Info struct {
		Version string `json:"version"`
	} `json:"info"`
}

// LatestStable returns the package's latest stable version from PyPI.
func (c *PyPIClient) LatestStable(ctx context.Context, pkg string) (string, error) {
	url := fmt.Sprintf("%s/pypi/%s/json", c.baseURL(), pkg)
	var doc pypiDocument
	if err := getJSON(ctx, httpClientOrDefault(c.HTTP), url, &doc); err != nil {
		return "", err
	}
	if doc.Info.Version == "" {
		return "", fmt.Errorf("PyPI returned no version for %q", pkg)
	}
	return doc.Info.Version, nil
}

func (c *PyPIClient) baseURL() string {
	if c.BaseURL != "" {
		return c.BaseURL
	}
	return DefaultPyPIBaseURL
}
