// Package smoke runs the post-upgrade smoke test: an MCP handshake plus a
// recall check (write a marker note, find it via search, clean up) against
// the exact pinned server command, in a disposable context.
//
// Isolation is the documented basic-memory mechanism (verified against
// 0.23.2 this session): BASIC_MEMORY_CONFIG_DIR redirects the config dir and
// SQLite database, and a fresh config's default project resolves its
// Markdown home from BASIC_MEMORY_HOME. Both point into a temp dir, so the
// user's ~/basic-memory store and real ~/.basic-memory config are never
// touched; removing the temp dir is the cleanup.
package smoke

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/henrihjm/brainbag/internal/channel"
	"github.com/henrihjm/brainbag/internal/mcp"
	"github.com/henrihjm/brainbag/internal/wiring"
)

// FallbackBasicMemoryVersion is used when neither a flag nor recorded state
// names the version to test. The channels work owns the tested-version build
// constant; this mirrors it so the packages agree.
const FallbackBasicMemoryVersion = channel.DefaultBasicMemoryVersion

// DefaultTimeout bounds the whole run; a first resolve may download packages.
const DefaultTimeout = 90 * time.Second

// Bounded retry for the search step: indexing after a fresh write may lag.
const (
	maxSearchAttempts = 5
	searchRetryDelay  = time.Second
)

// Spawner starts a server for the exact argv and env requested. The real
// implementation shells out; tests record argv/env and return a fake.
type Spawner interface {
	Spawn(argv []string, extraEnv []string) (*mcp.Client, error)
}

// Result reports what the run observed, for output and QA evidence.
type Result struct {
	ServerInfo    mcp.ServerInfo
	RecallToken   string
	RecallSnippet string
	ContextDir    string
}

// Options control the run; zero values mean defaults.
type Options struct {
	BasicMemoryVersion string
	Timeout            time.Duration
}

// Run executes handshake + recall in a disposable context. The context dir is
// removed before Run returns, success or failure.
func Run(ctx context.Context, sp Spawner, opts Options) (result Result, err error) {
	version := opts.BasicMemoryVersion
	if version == "" {
		version = FallbackBasicMemoryVersion
	}
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	dir, err := os.MkdirTemp("", "brainbag-smoke-")
	if err != nil {
		return Result{}, fmt.Errorf("create disposable context: %w", err)
	}
	result.ContextDir = dir
	defer func() {
		if rmErr := os.RemoveAll(dir); rmErr != nil && err == nil {
			err = fmt.Errorf("remove disposable context %s: %w", dir, rmErr)
		}
	}()

	client, err := sp.Spawn(wiring.ServerCommand(version), isolationEnv(dir))
	if err != nil {
		return result, err
	}
	defer client.Close()

	info, err := mcp.Handshake(ctx, client)
	if err != nil {
		return result, fmt.Errorf("handshake: %w", err)
	}
	result.ServerInfo = info

	token, err := newToken()
	if err != nil {
		return result, fmt.Errorf("generate recall token: %w", err)
	}
	result.RecallToken = token

	if _, err := mcp.CallTool(ctx, client, "write_note", map[string]any{
		"title":     "Brainbag Smoke Marker",
		"directory": "smoke",
		"content":   "Marker note for the brainbag recall check.\n\n" + token,
	}); err != nil {
		return result, fmt.Errorf("recall write: %w", err)
	}

	snippet, err := recallHit(ctx, client, token)
	if err != nil {
		return result, err
	}
	result.RecallSnippet = snippet
	return result, nil
}

// isolationEnv points basic-memory at the disposable context: config dir and
// database under <dir>/config, the default project's Markdown home under
// <dir>/store. The user's store is never addressed.
func isolationEnv(dir string) []string {
	return []string{
		"BASIC_MEMORY_CONFIG_DIR=" + filepath.Join(dir, "config"),
		"BASIC_MEMORY_HOME=" + filepath.Join(dir, "store"),
	}
}

// recallHit searches for the token and asserts a genuine hit. Bounded retry:
// the search index may lag the write by a moment.
func recallHit(ctx context.Context, client *mcp.Client, token string) (string, error) {
	var last string
	for attempt := 0; attempt < maxSearchAttempts; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return "", fmt.Errorf("recall search: %w", ctx.Err())
			case <-time.After(searchRetryDelay):
			}
		}
		text, err := mcp.CallTool(ctx, client, "search_notes", map[string]any{"query": token})
		if err != nil {
			return "", fmt.Errorf("recall search: %w", err)
		}
		if isGenuineHit(text, token) {
			return text, nil
		}
		last = text
	}
	return "", fmt.Errorf("recall check failed: marker %q not found in search results (last response: %s)", token, mcp.Truncate(last, 300))
}

// isGenuineHit guards a live trap observed in 0.23.2: a miss echoes the query
// back ("No results found for '<token>'"), so token containment alone would
// pass a failed recall. A genuine hit contains the token without the
// no-results wording.
func isGenuineHit(response, token string) bool {
	return strings.Contains(response, token) &&
		!strings.Contains(strings.ToLower(response), "no results found")
}

func newToken() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return "brainbag-smoke-" + hex.EncodeToString(b[:]), nil
}
