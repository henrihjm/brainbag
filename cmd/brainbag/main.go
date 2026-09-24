// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Command brainbag is the upgrade and version manager for the brainbag
// knowledge layer: stable/edge channels, pinned basic-memory, rollback,
// changelog, and a post-upgrade smoke test (spec: "A Go CLI, a state file,
// and a release pipeline").
package main

import (
	"os"

	"github.com/henrihjm/brainbag/internal/cli"
)

// version is injected at build time via ldflags: -X main.version={{.Version}}.
// Dev builds fall back to the "dev" marker (spec criterion 1).
var version = "dev"

func main() {
	if err := cli.Execute(version); err != nil {
		os.Exit(1)
	}
}
