// Package store resolves the basic-memory store layout (plain Markdown under
// $BASIC_MEMORY_HOME, default ~/basic-memory; config under
// $BASIC_MEMORY_CONFIG_DIR, default ~/.basic-memory — matching upstream
// 0.23.2) and owns the git-based sync engine over the store directory
// (spec locked decision: sync is git-based store sync).
package store

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Root returns the store directory: $BASIC_MEMORY_HOME when set, else
// ~/basic-memory (matches upstream 0.23.2 config_models.py).
func Root() (string, error) {
	if v := os.Getenv("BASIC_MEMORY_HOME"); v != "" {
		return v, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve home dir: %w", err)
	}
	return filepath.Join(home, "basic-memory"), nil
}

// Ensure creates the store directory when missing (sync treats "no store
// yet" as "not a git repo" and bootstraps it; idempotent for existing
// stores). Doctor intentionally does NOT call this — a missing store is a
// finding there, not something to paper over.
func Ensure(dir string) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create store dir %s: %w", dir, err)
	}
	return nil
}

// ConfigDir returns the config location for doctor sanity checks:
// $BASIC_MEMORY_CONFIG_DIR when set, else ~/.basic-memory.
func ConfigDir() (string, error) {
	if v := os.Getenv("BASIC_MEMORY_CONFIG_DIR"); v != "" {
		return v, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve home dir: %w", err)
	}
	return filepath.Join(home, ".basic-memory"), nil
}

// CountNotes counts Markdown files under root. A missing root is an error;
// unreadable subdirectories are skipped — a note count is best-effort by
// design and must not fail `status` over one unreadable folder.
func CountNotes(root string) (int, error) {
	if _, err := os.Stat(root); err != nil {
		return 0, fmt.Errorf("stat store root: %w", err)
	}
	count := 0
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			// Unreadable subtree: skip it, but surface a hard error only
			// when even the root entry fails.
			if d != nil && d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if !d.IsDir() && strings.HasSuffix(d.Name(), ".md") {
			count++
		}
		return nil
	})
	return count, err
}
