package store

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// ErrNoRemote is returned when --push/--pull targets a store without a git
// remote (spec: clear error + guidance when none exists).
var ErrNoRemote = errors.New("no git remote configured — add one with `git remote add origin <url>`, then re-run with --push/--pull")

// RepoState is the sync-relevant view of the store directory.
type RepoState struct {
	IsRepo     bool   `json:"is_repo"`
	Branch     string `json:"branch,omitempty"`
	Dirty      int    `json:"dirty"`
	LastCommit string `json:"last_commit,omitempty"`
	HasRemote  bool   `json:"has_remote"`
	RemoteName string `json:"remote_name,omitempty"`
}

// Op is one step of a sync plan.
type Op string

const (
	OpInit   Op = "init"
	OpStage  Op = "stage"
	OpCommit Op = "commit"
	OpPull   Op = "pull"
	OpPush   Op = "push"
)

// Plan is the ordered git operations the sync state machine produced.
type Plan struct {
	Ops     []Op
	Changed int
	Message string
}

// SyncPlan is the PURE sync state machine (unit-tested in git_test.go). It
// decides which operations a sync run needs without touching anything:
//
//	fresh store   → init, stage, commit ("brainbag sync: initial commit")
//	dirty repo    → stage, commit ("brainbag sync: N changed files")
//	clean repo    → nothing to commit; pull/push still honored
//	--pull/--push → require a configured remote, else ErrNoRemote
//
// Order is stage → commit → pull → push: local work is committed before
// pulling, so a pull never mixes half-staged files into a merge, and a push
// never races ahead of a requested pull. `Sync` executes the plan; nothing
// here runs git.
func SyncPlan(st RepoState, pull, push bool, message string) (Plan, error) {
	plan := Plan{}
	if !st.IsRepo {
		// A fresh store cannot pull or push — surface the remote guidance
		// before mutating anything.
		if pull || push {
			return Plan{}, ErrNoRemote
		}
		plan.Ops = []Op{OpInit, OpStage, OpCommit}
		plan.Message = firstNonEmpty(message, "brainbag sync: initial commit")
		return plan, nil
	}
	if st.Dirty > 0 {
		plan.Ops = append(plan.Ops, OpStage, OpCommit)
		plan.Changed = st.Dirty
		plan.Message = firstNonEmpty(message, fmt.Sprintf("brainbag sync: %d changed files", st.Dirty))
	}
	if pull {
		if !st.HasRemote {
			return Plan{}, ErrNoRemote
		}
		plan.Ops = append(plan.Ops, OpPull)
	}
	if push {
		if !st.HasRemote {
			return Plan{}, ErrNoRemote
		}
		plan.Ops = append(plan.Ops, OpPush)
	}
	return plan, nil
}

// SyncResult is the outcome of executing a sync plan (the --json data for
// `brainbag sync`, per spec: {changed, commit, pushed, pulled}).
type SyncResult struct {
	Inited  bool   `json:"inited,omitempty"`
	Changed int    `json:"changed"`
	Commit  string `json:"commit,omitempty"`
	Pushed  bool   `json:"pushed"`
	Pulled  bool   `json:"pulled"`
}

// Sync executes plan with real git calls against dir. Commits fall back to a
// brainbag-local identity (env-scoped to this invocation, never written to
// the user's git config) when the machine has none — a fresh machine must
// still be able to sync its store.
func Sync(ctx context.Context, dir string, plan Plan) (SyncResult, error) {
	res := SyncResult{Changed: plan.Changed}
	for _, op := range plan.Ops {
		switch op {
		case OpInit:
			if _, err := gitOut(ctx, dir, nil, "init", "-b", "main"); err != nil {
				return res, fmt.Errorf("git init: %w", err)
			}
			res.Inited = true
		case OpStage:
			if _, err := gitOut(ctx, dir, nil, "add", "-A"); err != nil {
				return res, fmt.Errorf("git add: %w", err)
			}
			// Measure staged reality, not the pre-run Inspect count: on a
			// fresh store there is no repo to inspect at plan time, and the
			// tree can change between Inspect and Sync anyway.
			staged, err := gitOut(ctx, dir, nil, "diff", "--cached", "--name-only")
			if err != nil {
				return res, fmt.Errorf("git diff --cached: %w", err)
			}
			res.Changed = countLines(staged)
		case OpCommit:
			out, err := gitOut(ctx, dir, gitIdentityEnv(ctx, dir), "commit", "-m", plan.Message)
			if err != nil {
				// git announces "nothing to commit" on STDOUT with exit 1
				// (stderr stays empty) — a tolerated no-op for clean or
				// empty stores; anything else is a real failure.
				if !strings.Contains(out, "nothing to commit") && !strings.Contains(err.Error(), "nothing to commit") {
					return res, fmt.Errorf("git commit: %w", err)
				}
			} else {
				if sha, err := gitOut(ctx, dir, nil, "rev-parse", "--short", "HEAD"); err == nil {
					res.Commit = strings.TrimSpace(sha)
				}
			}
		case OpPull:
			if _, err := gitOut(ctx, dir, nil, "pull", "--ff-only"); err != nil {
				return res, fmt.Errorf("git pull --ff-only: %w", err)
			}
			res.Pulled = true
		case OpPush:
			if _, err := gitOut(ctx, dir, nil, "push", "-u", "origin", "HEAD"); err != nil {
				return res, fmt.Errorf("git push: %w", err)
			}
			res.Pushed = true
		}
	}
	return res, nil
}

// Inspect reports the sync-relevant git state of dir. Read-only by
// contract: Inspect never mutates the store.
func Inspect(ctx context.Context, dir string) (RepoState, error) {
	st := RepoState{}
	if _, err := os.Stat(dir); err != nil {
		return st, fmt.Errorf("stat store dir: %w", err)
	}
	top, err := gitOut(ctx, dir, nil, "rev-parse", "--show-toplevel")
	if err != nil {
		// Exit 128 "not a git repository" is the common fresh-store case,
		// not an error.
		return st, nil
	}
	if cleaned := filepath.Clean(strings.TrimSpace(top)); cleaned != filepath.Clean(dir) {
		return st, fmt.Errorf("%s sits inside git repo %s — sync would touch the wrong repository", dir, cleaned)
	}
	st.IsRepo = true
	if b, err := gitOut(ctx, dir, nil, "rev-parse", "--abbrev-ref", "HEAD"); err == nil {
		st.Branch = strings.TrimSpace(b)
	}
	if out, err := gitOut(ctx, dir, nil, "status", "--porcelain", "-uall"); err == nil {
		st.Dirty = countLines(out)
	}
	if out, err := gitOut(ctx, dir, nil, "log", "-1", "--format=%h %s"); err == nil {
		st.LastCommit = strings.TrimSpace(out)
	}
	if remotes, err := gitOut(ctx, dir, nil, "remote"); err == nil {
		if lines := nonEmptyLines(remotes); len(lines) > 0 {
			st.HasRemote = true
			st.RemoteName = lines[0]
		}
	}
	return st, nil
}

// gitIdentityEnv returns env vars supplying a local identity when the
// machine has none configured (git refuses to commit otherwise). Empty when
// the user already has an identity — theirs wins.
func gitIdentityEnv(ctx context.Context, dir string) []string {
	email, err := gitOut(ctx, dir, nil, "config", "user.email")
	if err == nil && strings.TrimSpace(email) != "" {
		return nil
	}
	return []string{
		"GIT_AUTHOR_NAME=brainbag", "GIT_AUTHOR_EMAIL=brainbag@localhost",
		"GIT_COMMITTER_NAME=brainbag", "GIT_COMMITTER_EMAIL=brainbag@localhost",
	}
}

// gitOut runs git in dir with extra env (may be nil), returning stdout. On
// failure the error carries stderr — git's guidance lives there.
func gitOut(ctx context.Context, dir string, env []string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = dir
	if len(env) > 0 {
		cmd.Env = append(os.Environ(), env...)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		if msg := strings.TrimSpace(stderr.String()); msg != "" {
			return stdout.String(), fmt.Errorf("%w: %s", err, msg)
		}
		return stdout.String(), err
	}
	return stdout.String(), nil
}

func countLines(s string) int {
	n := 0
	for _, line := range strings.Split(s, "\n") {
		if strings.TrimSpace(line) != "" {
			n++
		}
	}
	return n
}

func nonEmptyLines(s string) []string {
	var out []string
	for _, line := range strings.Split(s, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			out = append(out, line)
		}
	}
	return out
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}
