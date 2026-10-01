// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli_test

import (
	"strings"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/state"
)

func TestVersionPrintsInjectedVersion(t *testing.T) {
	isolateConfig(t)

	out, err := runCLI(t, "v0.1.0", "version")
	if err != nil {
		t.Fatalf("version: %v", err)
	}
	if !strings.Contains(out, "brainbag: v0.1.0") {
		t.Errorf("output missing injected version, got:\n%s", out)
	}
	if !strings.Contains(out, "channel: stable") {
		t.Errorf("output missing default channel, got:\n%s", out)
	}
	if !strings.Contains(out, "basic-memory: not installed") {
		t.Errorf("output missing basic-memory status, got:\n%s", out)
	}
}

func TestVersionDevFallbackWithoutInjection(t *testing.T) {
	isolateConfig(t)

	out, err := runCLI(t, "dev", "version")
	if err != nil {
		t.Fatalf("version: %v", err)
	}
	if !strings.Contains(out, "brainbag: dev") {
		t.Errorf("uninjected build must print the dev marker, got:\n%s", out)
	}
}

func TestVersionShowsBasicMemoryPreviousAndLastUpgrade(t *testing.T) {
	isolateConfig(t)

	at := time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC)
	if err := state.Save(state.State{
		Channel:             state.ChannelStable,
		BrainbagVersion:     "v0.1.0",
		BrainbagPrevious:    "v0.0.9",
		BasicMemoryVersion:  "0.23.2",
		BasicMemoryPrevious: "0.23.1",
		LastUpgradeAt:       at,
	}); err != nil {
		t.Fatalf("Save(): %v", err)
	}

	out, err := runCLI(t, "v0.1.0", "version")
	if err != nil {
		t.Fatalf("version: %v", err)
	}
	if !strings.Contains(out, "basic-memory: 0.23.2 (previous: 0.23.1)") {
		t.Errorf("output missing basic-memory current/previous, got:\n%s", out)
	}
	if !strings.Contains(out, "last upgrade: 2026-09-24T12:00:00Z") {
		t.Errorf("output missing last upgrade time, got:\n%s", out)
	}
}
