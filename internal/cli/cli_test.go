// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

package cli_test

import (
	"bytes"
	"testing"

	"github.com/henrihjm/brainbag/internal/cli"
)

// runCLI executes one command against a fresh root command and returns its
// output, mirroring a fresh process invocation.
func runCLI(t *testing.T, version string, args ...string) (string, error) {
	t.Helper()
	return runCLIWith(t, version, nil, args...)
}

// runCLIWith executes one command against a root command built with the
// given options — the seam tests inject fake sources through.
func runCLIWith(t *testing.T, version string, opts []cli.Option, args ...string) (string, error) {
	t.Helper()
	var buf bytes.Buffer
	root := cli.NewRootCommand(version, opts...)
	root.SetOut(&buf)
	root.SetErr(&buf)
	root.SetArgs(args)
	err := root.Execute()
	return buf.String(), err
}

// isolateConfig points os.UserConfigDir at a fresh temp dir for the duration
// of the test, so commands never touch real user config.
func isolateConfig(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", dir)
	return dir
}
