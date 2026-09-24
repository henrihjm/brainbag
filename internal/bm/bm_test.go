// bm_test.go — wrapper-contract tests with an injected runner: no upstream
// binary needed. Pins the two 0.23.2 live findings: write-note's --folder
// is required (the wrapper supplies a default) and project add is safe to
// run unconditionally during init.
package bm

import (
	"context"
	"strings"
	"testing"
)

func TestWriteNoteAlwaysPassesFolder(t *testing.T) {
	var got []string
	cli := &CLI{Bin: "bm", Run: func(_ context.Context, _ string, _ []byte, args ...string) (string, string, error) {
		got = args
		return `{"file_path":"~/basic-memory/notes/x.md","action":"created"}`, "", nil
	}}

	// No folder given: the wrapper must supply one — upstream marks
	// --folder required and errors without it.
	res, err := cli.WriteNote(context.Background(), WriteOptions{Title: "x", Content: "hello"})
	if err != nil {
		t.Fatalf("WriteNote: %v", err)
	}
	if res.Action != "created" || res.FilePath == "" {
		t.Fatalf("unexpected result: %+v", res)
	}
	if !argsHave(got, "--folder", defaultFolder) {
		t.Errorf("WriteNote without folder: argv missing --folder %s: %v", defaultFolder, got)
	}

	// Explicit folder wins over the default.
	if _, err := cli.WriteNote(context.Background(), WriteOptions{Title: "x", Folder: "journal", Content: "hello"}); err != nil {
		t.Fatalf("WriteNote: %v", err)
	}
	if !argsHave(got, "--folder", "journal") {
		t.Errorf("WriteNote with folder: argv missing --folder journal: %v", got)
	}
}

func TestProjectAddArgv(t *testing.T) {
	var got []string
	cli := &CLI{Bin: "bm", Run: func(_ context.Context, _ string, _ []byte, args ...string) (string, string, error) {
		got = args
		return "registered", "", nil
	}}
	if _, err := cli.ProjectAdd(context.Background(), "main", "/store"); err != nil {
		t.Fatalf("ProjectAdd: %v", err)
	}
	if strings.Join(got, " ") != "project add main /store" {
		t.Errorf("ProjectAdd argv = %v, want [project add main /store]", got)
	}
}

// argsHave reports whether args contains key immediately followed by value.
func argsHave(args []string, key, value string) bool {
	for i, a := range args {
		if a == key && i+1 < len(args) && args[i+1] == value {
			return true
		}
	}
	return false
}
