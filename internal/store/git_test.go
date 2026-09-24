package store

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestSyncPlan(t *testing.T) {
	cases := []struct {
		name    string
		state   RepoState
		pull    bool
		push    bool
		message string
		wantOps []Op
		wantMsg string
		wantErr error
	}{
		{
			name:    "fresh store commits an initial commit",
			state:   RepoState{},
			wantOps: []Op{OpInit, OpStage, OpCommit},
			wantMsg: "brainbag sync: initial commit",
		},
		{
			name:    "fresh store with --push fails before mutating anything",
			state:   RepoState{},
			push:    true,
			wantErr: ErrNoRemote,
		},
		{
			name:    "fresh store with --pull fails before mutating anything",
			state:   RepoState{},
			pull:    true,
			wantErr: ErrNoRemote,
		},
		{
			name:    "dirty repo commits with the default message",
			state:   RepoState{IsRepo: true, Dirty: 3},
			wantOps: []Op{OpStage, OpCommit},
			wantMsg: "brainbag sync: 3 changed files",
		},
		{
			name:    "custom message wins over the default",
			state:   RepoState{IsRepo: true, Dirty: 1},
			message: "capture: weekly digest",
			wantOps: []Op{OpStage, OpCommit},
			wantMsg: "capture: weekly digest",
		},
		{
			name:    "clean repo is a no-op",
			state:   RepoState{IsRepo: true, Dirty: 0},
			wantOps: nil,
		},
		{
			name:    "clean repo with --pull pulls ff-only",
			state:   RepoState{IsRepo: true, HasRemote: true, RemoteName: "origin"},
			pull:    true,
			wantOps: []Op{OpPull},
		},
		{
			name:    "push without a remote is a clear error",
			state:   RepoState{IsRepo: true, Dirty: 2},
			push:    true,
			wantErr: ErrNoRemote,
		},
		{
			name:    "pull without a remote is a clear error",
			state:   RepoState{IsRepo: true},
			pull:    true,
			wantErr: ErrNoRemote,
		},
		{
			name:    "dirty repo with pull and push runs in order",
			state:   RepoState{IsRepo: true, Dirty: 2, HasRemote: true},
			pull:    true,
			push:    true,
			wantOps: []Op{OpStage, OpCommit, OpPull, OpPush},
			wantMsg: "brainbag sync: 2 changed files",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			plan, err := SyncPlan(tc.state, tc.pull, tc.push, tc.message)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("SyncPlan() error = %v, want %v", err, tc.wantErr)
			}
			if tc.wantErr != nil {
				return
			}
			if len(plan.Ops) != len(tc.wantOps) {
				t.Fatalf("ops = %v, want %v", plan.Ops, tc.wantOps)
			}
			for i, op := range tc.wantOps {
				if plan.Ops[i] != op {
					t.Errorf("ops[%d] = %q, want %q", i, plan.Ops[i], op)
				}
			}
			if plan.Message != tc.wantMsg {
				t.Errorf("message = %q, want %q", plan.Message, tc.wantMsg)
			}
		})
	}
}

// TestInspectAndSyncEndToEnd drives the engine against real git in a temp
// store: fresh init → commit → dirty commit → push error → push success →
// pull. git is assumed present (CI and dev sandboxes both have it).
func TestInspectAndSyncEndToEnd(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not available")
	}
	ctx := context.Background()
	dir := t.TempDir()

	// Fresh store: Inspect says not-a-repo, plan + Sync init and commit.
	st, err := Inspect(ctx, dir)
	if err != nil {
		t.Fatalf("Inspect(fresh): %v", err)
	}
	if st.IsRepo {
		t.Fatal("fresh store must not report IsRepo")
	}
	if err := os.WriteFile(filepath.Join(dir, "about-me.md"), []byte("# about me\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	plan, err := SyncPlan(st, false, false, "")
	if err != nil {
		t.Fatalf("SyncPlan(fresh): %v", err)
	}
	res, err := Sync(ctx, dir, plan)
	if err != nil {
		t.Fatalf("Sync(fresh): %v", err)
	}
	if !res.Inited || res.Commit == "" || res.Changed != 1 {
		t.Errorf("Sync(fresh) = %+v; want inited, one changed file, a commit sha", res)
	}

	st, err = Inspect(ctx, dir)
	if err != nil {
		t.Fatalf("Inspect(after init): %v", err)
	}
	if !st.IsRepo || st.Dirty != 0 || st.Branch != "main" || st.LastCommit == "" {
		t.Errorf("Inspect(after init) = %+v; want repo on main, clean, with a commit", st)
	}

	// Dirty repo: one more file, sync commits it.
	if err := os.WriteFile(filepath.Join(dir, "projects.md"), []byte("# projects\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	st, _ = Inspect(ctx, dir)
	if st.Dirty != 1 {
		t.Fatalf("Inspect(dirty) = %+v; want dirty=1", st)
	}
	plan, err = SyncPlan(st, false, false, "")
	if err != nil {
		t.Fatalf("SyncPlan(dirty): %v", err)
	}
	res, err = Sync(ctx, dir, plan)
	if err != nil {
		t.Fatalf("Sync(dirty): %v", err)
	}
	if res.Changed != 1 || res.Commit == "" {
		t.Errorf("Sync(dirty) = %+v; want one changed file and a commit", res)
	}

	// Push without a remote: SyncPlan refuses with the clear guidance error.
	st, _ = Inspect(ctx, dir)
	if _, err := SyncPlan(st, false, true, ""); !errors.Is(err, ErrNoRemote) {
		t.Fatalf("SyncPlan(push, no remote) error = %v, want ErrNoRemote", err)
	}

	// With a remote: push succeeds, and a second clone can pull.
	bare := t.TempDir()
	if out, err := exec.Command("git", "init", "--bare", "-b", "main", bare).CombinedOutput(); err != nil {
		t.Fatalf("git init --bare: %v: %s", err, out)
	}
	if out, err := exec.Command("git", "-C", dir, "remote", "add", "origin", bare).CombinedOutput(); err != nil {
		t.Fatalf("git remote add: %v: %s", err, out)
	}
	st, _ = Inspect(ctx, dir)
	if !st.HasRemote || st.RemoteName != "origin" {
		t.Fatalf("Inspect(remote) = %+v; want origin", st)
	}
	plan, err = SyncPlan(st, false, true, "")
	if err != nil {
		t.Fatalf("SyncPlan(push): %v", err)
	}
	res, err = Sync(ctx, dir, plan)
	if err != nil {
		t.Fatalf("Sync(push): %v", err)
	}
	if !res.Pushed {
		t.Errorf("Sync(push) = %+v; want pushed", res)
	}

	// Pull path: a fresh clone pulls ff-only from the same bare remote.
	clone := t.TempDir() + "/clone"
	if out, err := exec.Command("git", "clone", bare, clone).CombinedOutput(); err != nil {
		t.Fatalf("git clone: %v: %s", err, out)
	}
	st, _ = Inspect(ctx, clone)
	plan, err = SyncPlan(st, true, false, "")
	if err != nil {
		t.Fatalf("SyncPlan(pull): %v", err)
	}
	res, err = Sync(ctx, clone, plan)
	if err != nil {
		t.Fatalf("Sync(pull): %v", err)
	}
	if !res.Pulled {
		t.Errorf("Sync(pull) = %+v; want pulled", res)
	}
}

// TestInspectRejectsNestedRepo pins the guard that keeps sync from touching
// a parent repository when the store happens to sit inside one.
func TestInspectRejectsNestedRepo(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not available")
	}
	ctx := context.Background()
	outer := t.TempDir()
	if out, err := exec.Command("git", "init", outer).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v: %s", err, out)
	}
	inner := filepath.Join(outer, "basic-memory")
	if err := os.MkdirAll(inner, 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := Inspect(ctx, inner); err == nil {
		t.Fatal("Inspect() on a store nested inside another repo must fail")
	}
}
