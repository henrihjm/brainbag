// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

// Package state owns brainbag's version state: which channel is selected and
// which versions of brainbag and basic-memory are installed (and were, before
// the last upgrade — rollback reads the previous fields).
//
// The state file lives under os.UserConfigDir()/brainbag/state.json and never
// inside ~/basic-memory: that store is user data (AGENTS.md hygiene).
package state

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// Channel values brainbag understands.
const (
	ChannelStable = "stable"
	ChannelEdge   = "edge"
)

// State is the full on-disk version record. The Previous fields are recorded
// BEFORE any replacement — rollback and the smoke-failure recovery path both
// read them (spec: "State — one file, brainbag-owned").
type State struct {
	Channel             string    `json:"channel"` // "stable" | "edge"
	BrainbagVersion     string    `json:"brainbag_version"`
	BrainbagPrevious    string    `json:"brainbag_previous,omitempty"`
	BasicMemoryVersion  string    `json:"basic_memory_version"`
	BasicMemoryPrevious string    `json:"basic_memory_previous,omitempty"`
	LastUpgradeAt       time.Time `json:"last_upgrade_at,omitempty"`
}

// Default returns the state assumed before any upgrade has run: the stable
// channel and nothing installed yet.
func Default() State {
	return State{Channel: ChannelStable}
}

// path returns the state file path under os.UserConfigDir()/brainbag.
func path() (string, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("resolve user config dir: %w", err)
	}
	return filepath.Join(dir, "brainbag", "state.json"), nil
}

// Load reads the state file. A missing file is not an error — the default
// state (stable channel) is returned instead.
func Load() (State, error) {
	p, err := path()
	if err != nil {
		return State{}, err
	}
	data, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		return Default(), nil
	}
	if err != nil {
		return State{}, fmt.Errorf("read state: %w", err)
	}
	var s State
	if err := json.Unmarshal(data, &s); err != nil {
		return State{}, fmt.Errorf("parse state %s: %w", p, err)
	}
	return s, nil
}

// Save atomically writes the state: temp file + rename in the same directory,
// so a crash mid-write can never leave a truncated state.json.
func Save(s State) error {
	p, err := path()
	if err != nil {
		return err
	}
	dir := filepath.Dir(p)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create state dir: %w", err)
	}
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return fmt.Errorf("encode state: %w", err)
	}
	data = append(data, '\n')

	tmp, err := os.CreateTemp(dir, ".state.json-*")
	if err != nil {
		return fmt.Errorf("create temp state file: %w", err)
	}
	defer os.Remove(tmp.Name()) // no-op after a successful rename

	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return fmt.Errorf("write state: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return fmt.Errorf("sync state: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close state: %w", err)
	}
	if err := os.Rename(tmp.Name(), p); err != nil {
		return fmt.Errorf("install state file: %w", err)
	}
	return nil
}
