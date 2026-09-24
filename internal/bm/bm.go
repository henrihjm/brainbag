// Package bm wraps the basic-memory CLI surface verified for v0.23.2
// (research art_ES2om7Ur §2): exec wrappers that parse upstream JSON where
// it exists natively and never assume it where it doesn't.
package bm

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"

	"github.com/henrihjm/brainbag/internal/uvtool"
)

// RunFunc executes bin with args (stdin carries optional process input) and
// returns stdout and stderr separately — upstream logs to stderr; JSON
// answers land on stdout. Injected in tests.
type RunFunc func(ctx context.Context, bin string, stdin []byte, args ...string) (stdout, stderr string, err error)

// CLI runs the basic-memory binary at Bin through Run.
type CLI struct {
	Bin string
	Run RunFunc
}

// NewCLI resolves the basic-memory binary (bm, falling back to
// basic-memory) and shells out for real.
func NewCLI() (*CLI, error) {
	bin, err := locateBasicMemory()
	if err != nil {
		return nil, err
	}
	return &CLI{Bin: bin, Run: execRun}, nil
}

// locateBasicMemory prefers the short `bm` console script; both resolve to
// the same Typer app in 0.23.2.
func locateBasicMemory() (string, error) {
	if p, err := uvtool.Locate("bm"); err == nil {
		return p, nil
	}
	return uvtool.Locate("basic-memory")
}

func execRun(ctx context.Context, bin string, stdin []byte, args ...string) (string, string, error) {
	cmd := exec.CommandContext(ctx, bin, args...)
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	return stdout.String(), stderr.String(), err
}

func (c *CLI) run(ctx context.Context, stdin []byte, args ...string) (string, error) {
	stdout, stderr, err := c.Run(ctx, c.Bin, stdin, args...)
	if err != nil {
		detail := firstNonEmpty(strings.TrimSpace(stderr), strings.TrimSpace(stdout), err.Error())
		return stdout, fmt.Errorf("bm %s: %s", strings.Join(args, " "), truncate(detail, 400))
	}
	return stdout, nil
}

// StatusJSON runs `status --json` and returns the upstream JSON verbatim
// (native JSON upstream in 0.23.2).
func (c *CLI) StatusJSON(ctx context.Context) (json.RawMessage, error) {
	out, err := c.run(ctx, nil, "status", "--json")
	if err != nil {
		return nil, err
	}
	return rawJSON(out)
}

// ProjectListJSON runs `project list --json` (native JSON upstream).
func (c *CLI) ProjectListJSON(ctx context.Context) (json.RawMessage, error) {
	out, err := c.run(ctx, nil, "project", "list", "--json")
	if err != nil {
		return nil, err
	}
	return rawJSON(out)
}

// DoctorText runs `doctor` — no JSON mode upstream in 0.23.2 — and returns
// its combined output for doctor to fold into its checks.
func (c *CLI) DoctorText(ctx context.Context) (string, error) {
	stdout, stderr, err := c.Run(ctx, c.Bin, nil, "doctor")
	combined := strings.TrimSpace(stdout)
	if stderr != "" {
		combined = strings.TrimSpace(combined + "\n" + stderr)
	}
	if err != nil {
		return combined, fmt.Errorf("bm doctor: %s", truncate(firstNonEmpty(strings.TrimSpace(stderr), strings.TrimSpace(stdout), err.Error()), 400))
	}
	return combined, nil
}

// SearchOptions mirror the search-notes flags brainbag passes through
// (spec: --project --tag --page-size --plain).
type SearchOptions struct {
	Project  string
	Tag      string
	PageSize int
	Plain    bool
}

func (o SearchOptions) args() []string {
	var a []string
	if o.Project != "" {
		a = append(a, "--project", o.Project)
	}
	if o.Tag != "" {
		a = append(a, "--tag", o.Tag)
	}
	if o.PageSize > 0 {
		a = append(a, "--page-size", strconv.Itoa(o.PageSize))
	}
	// --json and --plain are mutually exclusive upstream; exactly one is
	// always passed so the caller knows what shape to expect.
	if o.Plain {
		a = append(a, "--plain")
	} else {
		a = append(a, "--json")
	}
	return a
}

// SearchNotesJSON runs `tool search-notes` and returns the upstream JSON
// verbatim (native JSON upstream, with auto-JSON when piped).
func (c *CLI) SearchNotesJSON(ctx context.Context, query string, o SearchOptions) (json.RawMessage, error) {
	args := append([]string{"tool", "search-notes", query}, o.args()...)
	out, err := c.run(ctx, nil, args...)
	if err != nil {
		return nil, err
	}
	return rawJSON(out)
}

// SearchNotesPlain runs `tool search-notes --plain` and returns upstream
// human text unchanged.
func (c *CLI) SearchNotesPlain(ctx context.Context, query string, o SearchOptions) (string, error) {
	o.Plain = true
	args := append([]string{"tool", "search-notes", query}, o.args()...)
	return c.run(ctx, nil, args...)
}

// WriteOptions mirror write-note's inputs (0.23.2: --title --folder --tags
// --content/--stdin --overwrite --project).
type WriteOptions struct {
	Title     string
	Folder    string
	Tags      []string
	Overwrite bool
	Project   string
	Content   string
	FromStdin bool
}

// WriteResult is the write-note JSON return in 0.23.2: where the note
// landed and what happened to it.
type WriteResult struct {
	FilePath string `json:"file_path"`
	Action   string `json:"action"` // created | updated | conflict
}

// WriteNote runs `tool write-note` and parses its JSON return. Content
// rides on --content for short notes or stdin for the --stdin flow.
func (c *CLI) WriteNote(ctx context.Context, o WriteOptions) (*WriteResult, error) {
	args := []string{"tool", "write-note"}
	var stdin []byte
	if o.Title != "" {
		args = append(args, "--title", o.Title)
	}
	if o.Folder != "" {
		args = append(args, "--folder", o.Folder)
	}
	if len(o.Tags) > 0 {
		args = append(args, "--tags", strings.Join(o.Tags, ","))
	}
	if o.Project != "" {
		args = append(args, "--project", o.Project)
	}
	if o.Overwrite {
		args = append(args, "--overwrite")
	}
	if o.FromStdin {
		args = append(args, "--stdin")
		stdin = []byte(o.Content)
	} else {
		args = append(args, "--content", o.Content)
	}
	out, err := c.run(ctx, stdin, args...)
	if err != nil {
		return nil, err
	}
	var res WriteResult
	if err := json.Unmarshal([]byte(out), &res); err != nil {
		return nil, fmt.Errorf("parse write-note output as JSON (0.23.2 returns {file_path, action}): %w; output: %s", err, truncate(out, 400))
	}
	return &res, nil
}

// ReadNoteText runs `tool read-note <identifier>` and returns the note's
// Markdown text.
func (c *CLI) ReadNoteText(ctx context.Context, identifier string) (string, error) {
	return c.run(ctx, nil, "tool", "read-note", identifier)
}

// Stream execs the binary with stdio wired through to the process — the
// passthrough used by `mcp`, `serve`, and human-mode `import`. The returned
// error is the upstream *exec.ExitError so callers can mirror exit codes.
func (c *CLI) Stream(ctx context.Context, args ...string) error {
	cmd := exec.CommandContext(ctx, c.Bin, args...)
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

// CaptureOutput execs the binary capturing combined output — JSON-mode
// passthrough for the importers, which have no native JSON in 0.23.2.
func (c *CLI) CaptureOutput(ctx context.Context, args ...string) (string, error) {
	out, err := exec.CommandContext(ctx, c.Bin, args...).CombinedOutput()
	return string(out), err
}

// McpServeArgs builds the HTTP-server argv for `brainbag serve`:
// mcp --transport streamable-http with passthrough bind flags (upstream
// defaults 0.0.0.0:8000/mcp in 0.23.2 mcp.py). Kept beside Stream so the
// server lane and its argv live in one package.
func McpServeArgs(host, port, path, project string) []string {
	args := []string{"mcp", "--transport", "streamable-http", "--host", host, "--port", port, "--path", path}
	if project != "" {
		args = append(args, "--project", project)
	}
	return args
}

// SearchResult is the tolerant view of one search-notes hit. 0.23.2's JSON
// shape is not a stable contract, so parsing stays defensive: known fields
// map by name, everything else is ignored.
type SearchResult struct {
	Title     string `json:"title"`
	Permalink string `json:"permalink"`
	FilePath  string `json:"file_path"`
	Snippet   string `json:"snippet"`
}

// ParseSearchResults extracts hits from upstream search-notes JSON: the
// answer is either {"results": [...]} or a bare array.
func ParseSearchResults(raw json.RawMessage) ([]SearchResult, error) {
	var wrapped struct {
		Results []SearchResult `json:"results"`
	}
	if err := json.Unmarshal(raw, &wrapped); err == nil && wrapped.Results != nil {
		return wrapped.Results, nil
	}
	var bare []SearchResult
	if err := json.Unmarshal(raw, &bare); err == nil && bare != nil {
		return bare, nil
	}
	return nil, fmt.Errorf("unrecognized search-notes JSON shape: %s", truncate(string(raw), 200))
}

// rawJSON validates that out is one JSON value and returns it verbatim.
func rawJSON(out string) (json.RawMessage, error) {
	trimmed := strings.TrimSpace(out)
	if !json.Valid([]byte(trimmed)) {
		return nil, fmt.Errorf("upstream did not return valid JSON: %s", truncate(trimmed, 400))
	}
	return json.RawMessage(trimmed), nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
