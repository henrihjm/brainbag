// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/henrihjm/brainbag/internal/state"
)

func TestChannelGetShowsDefaultStable(t *testing.T) {
	isolateConfig(t)

	out, err := runCLI(t, "dev", "channel")
	if err != nil {
		t.Fatalf("channel: %v", err)
	}
	if !strings.Contains(out, "channel: stable") {
		t.Errorf("channel get must show the default, got:\n%s", out)
	}
}

func TestChannelSetPersistsAcrossInvocations(t *testing.T) {
	dir := isolateConfig(t)

	if out, err := runCLI(t, "dev", "channel", "edge"); err != nil || !strings.Contains(out, "channel set to edge") {
		t.Fatalf("channel edge: err=%v, out=%q", err, out)
	}

	// A fresh root command — a new process in production — must read the
	// persisted value back.
	out, err := runCLI(t, "dev", "channel")
	if err != nil {
		t.Fatalf("channel (get): %v", err)
	}
	if !strings.Contains(out, "channel: edge") {
		t.Errorf("channel get after set must show edge, got:\n%s", out)
	}

	data, err := os.ReadFile(filepath.Join(dir, "brainbag", "state.json"))
	if err != nil {
		t.Fatalf("ReadFile(state.json): %v", err)
	}
	if !strings.Contains(string(data), `"channel": "edge"`) {
		t.Errorf("state.json missing persisted channel, got:\n%s", data)
	}
}

func TestChannelSetPreservesOtherStateFields(t *testing.T) {
	isolateConfig(t)

	if err := state.Save(state.State{
		Channel:            state.ChannelStable,
		BasicMemoryVersion: "0.23.2",
	}); err != nil {
		t.Fatalf("Save(): %v", err)
	}

	if _, err := runCLI(t, "dev", "channel", "edge"); err != nil {
		t.Fatalf("channel edge: %v", err)
	}

	st, err := state.Load()
	if err != nil {
		t.Fatalf("Load(): %v", err)
	}
	if st.Channel != state.ChannelEdge {
		t.Errorf("Channel = %q, want edge", st.Channel)
	}
	if st.BasicMemoryVersion != "0.23.2" {
		t.Errorf("channel set must not clobber other fields; BasicMemoryVersion = %q", st.BasicMemoryVersion)
	}
}

func TestChannelRejectsInvalidChannel(t *testing.T) {
	dir := isolateConfig(t)

	if _, err := runCLI(t, "dev", "channel", "nightly"); err == nil {
		t.Fatal("invalid channel name must be rejected")
	}
	if _, statErr := os.Stat(filepath.Join(dir, "brainbag", "state.json")); !os.IsNotExist(statErr) {
		t.Errorf("rejected channel must not write state: %v", statErr)
	}
}
