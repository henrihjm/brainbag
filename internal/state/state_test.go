// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package state_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/henrihjm/brainbag/internal/state"
)

// isolateConfig points os.UserConfigDir at a fresh temp dir for the duration
// of the test, so Load/Save never touch real user config.
func isolateConfig(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", dir)
	return dir
}

func TestLoadMissingFileReturnsDefaultStable(t *testing.T) {
	isolateConfig(t)

	got, err := state.Load()
	if err != nil {
		t.Fatalf("Load() with no state file: %v", err)
	}
	if want := state.Default(); !reflect.DeepEqual(got, want) {
		t.Fatalf("Load() = %+v, want %+v", got, want)
	}
	if got.Channel != state.ChannelStable {
		t.Errorf("default channel = %q, want %q", got.Channel, state.ChannelStable)
	}
}

func TestSaveLoadRoundTrip(t *testing.T) {
	isolateConfig(t)

	in := state.State{
		Channel:             state.ChannelEdge,
		BrainbagVersion:     "v0.2.0",
		BrainbagPrevious:    "v0.1.0",
		BasicMemoryVersion:  "0.23.2",
		BasicMemoryPrevious: "0.23.1",
		LastUpgradeAt:       time.Date(2026, 9, 24, 12, 0, 0, 0, time.UTC),
	}
	if err := state.Save(in); err != nil {
		t.Fatalf("Save(): %v", err)
	}

	got, err := state.Load()
	if err != nil {
		t.Fatalf("Load(): %v", err)
	}
	for _, c := range []struct{ name, got, want string }{
		{"Channel", got.Channel, in.Channel},
		{"BrainbagVersion", got.BrainbagVersion, in.BrainbagVersion},
		{"BrainbagPrevious", got.BrainbagPrevious, in.BrainbagPrevious},
		{"BasicMemoryVersion", got.BasicMemoryVersion, in.BasicMemoryVersion},
		{"BasicMemoryPrevious", got.BasicMemoryPrevious, in.BasicMemoryPrevious},
	} {
		if c.got != c.want {
			t.Errorf("%s = %q, want %q", c.name, c.got, c.want)
		}
	}
	if !got.LastUpgradeAt.Equal(in.LastUpgradeAt) {
		t.Errorf("LastUpgradeAt = %v, want %v", got.LastUpgradeAt, in.LastUpgradeAt)
	}
}

func TestSaveLeavesNoTempFilesAndSetsTightMode(t *testing.T) {
	dir := isolateConfig(t)

	// Save twice: the second write exercises the overwrite-via-rename path.
	if err := state.Save(state.Default()); err != nil {
		t.Fatalf("first Save(): %v", err)
	}
	if err := state.Save(state.Default()); err != nil {
		t.Fatalf("second Save(): %v", err)
	}

	p := filepath.Join(dir, "brainbag", "state.json")
	entries, err := os.ReadDir(filepath.Dir(p))
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".state.json-") {
			t.Errorf("temp file left behind: %s", e.Name())
		}
	}
	info, err := os.Stat(p)
	if err != nil {
		t.Fatalf("Stat(state.json): %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("state.json mode = %v, want 0600", info.Mode().Perm())
	}
}

func TestLoadCorruptStateErrors(t *testing.T) {
	dir := isolateConfig(t)

	p := filepath.Join(dir, "brainbag", "state.json")
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if err := os.WriteFile(p, []byte("{not json"), 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	if _, err := state.Load(); err == nil {
		t.Fatal("corrupt state must return an error, not silently fall back to defaults")
	}
}
