// capture.go — `brainbag capture`: wraps `bm tool write-note`. Content from
// positional arg, --stdin, or $EDITOR; surfaces the returned file_path and
// action (created|updated|conflict); conflict exits non-zero unless
// --overwrite (spec command map).
package cli

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/henrihjm/brainbag/internal/bm"
	"github.com/henrihjm/brainbag/internal/jsonout"
	"github.com/spf13/cobra"
)

func newCaptureCommand(o *options) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "capture [content]",
		Short: "Write a note to the store (basic-memory tool write-note)",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			title, _ := cmd.Flags().GetString("title")
			folder, _ := cmd.Flags().GetString("folder")
			tagsCSV, _ := cmd.Flags().GetString("tags")
			overwrite, _ := cmd.Flags().GetBool("overwrite")
			project, _ := cmd.Flags().GetString("project")
			fromStdin, _ := cmd.Flags().GetBool("stdin")

			content, err := captureContent(cmd, args, fromStdin)
			if err != nil {
				return failJSON(cmd, "capture_no_content", err, "pass content as an argument, pipe it with --stdin, or set EDITOR")
			}
			opts := bm.WriteOptions{
				Title:     title,
				Folder:    folder,
				Tags:      splitTags(tagsCSV),
				Overwrite: overwrite,
				Project:   project,
				Content:   content,
				FromStdin: fromStdin,
			}

			bmcli, err := resolveBM(cmd, o)
			if err != nil {
				return err
			}
			res, err := bmcli.WriteNote(cmd.Context(), opts)
			if err != nil {
				return failJSON(cmd, "capture_failed", err, "check the store with `brainbag doctor`")
			}
			if res.Action == "conflict" && !overwrite {
				err := fmt.Errorf("note already exists: %s", res.FilePath)
				return failJSON(cmd, "capture_conflict", err, "re-run with --overwrite to replace it")
			}

			if jsonFlag(cmd) {
				return emit(cmd, jsonout.Envelope{OK: true, Command: "capture", Data: map[string]any{
					"file_path": res.FilePath,
					"action":    res.Action,
				}})
			}
			fmt.Fprintf(cmd.OutOrStdout(), "%s %s\n", res.Action, res.FilePath)
			return nil
		},
	}
	cmd.Flags().String("title", "", "note title (required upstream)")
	cmd.Flags().String("folder", "", "target folder inside the store (default: notes — required upstream, supplied automatically)")
	cmd.Flags().String("tags", "", "comma-separated tags")
	cmd.Flags().Bool("overwrite", false, "replace an existing note")
	cmd.Flags().String("project", "", "target basic-memory project")
	cmd.Flags().Bool("stdin", false, "read note content from stdin")
	addJSONFlag(cmd)
	return cmd
}

// captureContent resolves the note body: positional arg, --stdin, or
// $EDITOR (write buffer to a temp file, open the editor, read it back).
// Empty content is an error in every path.
func captureContent(cmd *cobra.Command, args []string, fromStdin bool) (string, error) {
	switch {
	case fromStdin:
		b, err := io.ReadAll(cmd.InOrStdin())
		if err != nil {
			return "", fmt.Errorf("read stdin: %w", err)
		}
		s := strings.TrimSpace(string(b))
		if s == "" {
			return "", fmt.Errorf("stdin was empty")
		}
		return s, nil
	case len(args) == 1:
		s := strings.TrimSpace(args[0])
		if s == "" {
			return "", fmt.Errorf("content argument was empty")
		}
		return s, nil
	default:
		s, err := editorContent(cmd)
		if err != nil {
			return "", err
		}
		if strings.TrimSpace(s) == "" {
			return "", fmt.Errorf("editor buffer was empty")
		}
		return s, nil
	}
}

// editorContent opens $EDITOR (vi fallback) on a temp file and returns the
// edited buffer.
func editorContent(cmd *cobra.Command) (string, error) {
	editor := os.Getenv("EDITOR")
	if editor == "" {
		editor = "vi"
	}
	tmp, err := os.CreateTemp("", "brainbag-capture-*.md")
	if err != nil {
		return "", fmt.Errorf("temp file: %w", err)
	}
	path := tmp.Name()
	defer os.Remove(path)
	if err := tmp.Close(); err != nil {
		return "", err
	}

	ed := exec.Command(editor, path) //nolint:gosec // editor comes from the user's own environment
	ed.Stdin = cmd.InOrStdin()
	ed.Stdout = cmd.OutOrStdout()
	ed.Stderr = cmd.ErrOrStderr()
	if err := ed.Run(); err != nil {
		return "", fmt.Errorf("editor %s failed: %w", editor, err)
	}
	b, err := os.ReadFile(filepath.Clean(path))
	if err != nil {
		return "", err
	}
	return string(bytes.TrimSuffix(b, []byte("\n"))), nil
}

// splitTags turns a comma-separated tag list into clean values.
func splitTags(csv string) []string {
	if strings.TrimSpace(csv) == "" {
		return nil
	}
	parts := strings.Split(csv, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}
