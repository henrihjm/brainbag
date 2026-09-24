//! brainbag — the git-native sync engine's binary.
//!
//! The sync commands (`sync init/join/run/status/doctor`) land in later
//! phases; today the binary exposes the per-note three-way merge engine
//! (vault-core) as a git-merge-driver-style plumbing command so the merge
//! matrix is reachable from shells and from the future sync cycle's
//! external-driver path.

use std::fs;
use std::io::Write as _;
use std::process::ExitCode;

use vault_core::merge_note;

const USAGE: &str = "brainbag — git-native sync engine (work in progress)

USAGE:
    brainbag merge-note <base> <local> <remote>
        Three-way merge of one Markdown note. Prints the merged note to
        stdout. A missing file counts as an absent (deleted) side. Exit 0 on
        a clean merge; exit 1 when conflicts were preserved as keep-both
        markers (the merged note is still printed); exit 2 on usage or I/O
        errors.
";

/// What one `merge-note` invocation produced. `content: None` means the
/// note stays deleted (absent on both sides) — a clean outcome with no
/// output.
struct MergeOutcome {
    content: Option<String>,
    conflicts: Vec<String>,
}

/// Why `run` failed, mapped to exit codes by `main`.
enum CliError {
    Usage(String),
    Io(String),
}

/// A missing file is an absent (deleted) side — how delete-vs-edit rows
/// arrive here. Any other read error is fatal.
fn read_side(path: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{path}: {e}")),
    }
}

fn merge_files(base: &str, local: &str, remote: &str) -> Result<MergeOutcome, String> {
    let b = read_side(base)?;
    let l = read_side(local)?;
    let r = read_side(remote)?;
    let merged = merge_note(b.as_deref(), l.as_deref(), r.as_deref());
    let conflicts = merged
        .conflicts
        .iter()
        .map(|c| match &c.key {
            Some(key) => format!("{:?} on key {key:?}", c.kind),
            None => format!("{:?}", c.kind),
        })
        .collect();
    // None means deleted on both sides — the policy outcome is "stays
    // deleted", a clean result with no output.
    Ok(MergeOutcome {
        content: merged.content,
        conflicts,
    })
}

fn run(args: Vec<String>) -> Result<MergeOutcome, CliError> {
    // args[0] is the program name; patterns below match on what follows.
    match args.as_slice() {
        [] | [_] => Err(CliError::Usage("missing subcommand".to_string())),
        [_, sub] => Err(CliError::Usage(format!("missing arguments for {sub:?}"))),
        [_, sub, ..] if sub.as_str() != "merge-note" => {
            Err(CliError::Usage(format!("unknown subcommand {sub:?}")))
        }
        [_, sub, base, local, remote] if sub.as_str() == "merge-note" => {
            merge_files(base, local, remote).map_err(CliError::Io)
        }
        _ => Err(CliError::Usage(
            "merge-note takes exactly three paths: <base> <local> <remote>".to_string(),
        )),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    match run(args) {
        Ok(outcome) => {
            if let Some(content) = &outcome.content {
                let mut stdout = std::io::stdout().lock();
                let _ = stdout.write_all(content.as_bytes());
            }
            if outcome.conflicts.is_empty() {
                ExitCode::SUCCESS
            } else {
                let mut stderr = std::io::stderr().lock();
                for c in &outcome.conflicts {
                    let _ = writeln!(stderr, "conflict: {c}");
                }
                ExitCode::from(1)
            }
        }
        Err(CliError::Usage(msg)) => {
            eprintln!("error: {msg}\n\n{USAGE}");
            ExitCode::from(2)
        }
        Err(CliError::Io(msg)) => {
            eprintln!("error: {msg}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{merge_files, MergeOutcome};
    use std::fs;
    use tempfile::tempdir;

    /// Writes the three sides into a temp dir; `None` skips a file so the
    /// test can express a deleted side.
    fn write_sides(
        dir: &std::path::Path,
        base: Option<&str>,
        local: Option<&str>,
        remote: Option<&str>,
    ) -> (String, String, String) {
        let mut paths = Vec::new();
        for (name, content) in [("base", base), ("local", local), ("remote", remote)] {
            let path = dir.join(name);
            let path = path.to_string_lossy().to_string();
            match content {
                Some(text) => {
                    fs::write(&path, text).expect("write side");
                }
                None => {
                    let _ = fs::remove_file(&path);
                }
            }
            paths.push(path);
        }
        let p = |i: usize| paths[i].clone();
        (p(0), p(1), p(2))
    }

    #[test]
    fn merge_note_command_merges_non_overlapping_edits() {
        let dir = tempdir().unwrap();
        let (base, local, remote) = write_sides(
            dir.path(),
            Some("a\nb\nc\n"),
            Some("a\nL\nb\nc\n"),
            Some("a\nb\nC\n"),
        );
        let out: MergeOutcome = merge_files(&base, &local, &remote).unwrap();
        assert!(out.conflicts.is_empty());
        assert_eq!(out.content.as_deref(), Some("a\nL\nb\nC\n"));
    }

    #[test]
    fn missing_file_counts_as_deleted_side() {
        let dir = tempdir().unwrap();
        // Remote deleted the note; local edited it — edit wins (resurrect),
        // surfaced as one diagnostic per the policy table.
        let (base, local, remote) =
            write_sides(dir.path(), Some("a\nb\n"), Some("a\nb\nedited\n"), None);
        let out = merge_files(&base, &local, &remote).unwrap();
        assert_eq!(out.conflicts.len(), 1);
        assert_eq!(out.content.as_deref(), Some("a\nb\nedited\n"));
    }

    #[test]
    fn conflict_surfaces_in_outcome_and_markers() {
        let dir = tempdir().unwrap();
        let (base, local, remote) = write_sides(
            dir.path(),
            Some("a\nb\n"),
            Some("a\nLOCAL\n"),
            Some("a\nREMOTE\n"),
        );
        let out = merge_files(&base, &local, &remote).unwrap();
        assert_eq!(out.conflicts.len(), 1);
        assert!(out
            .content
            .as_deref()
            .unwrap_or_default()
            .contains(vault_core::KEEP_BOTH_BEGIN));
    }

    #[test]
    fn deleted_on_both_sides_is_a_clean_no_output() {
        let dir = tempdir().unwrap();
        let (base, local, remote) = write_sides(dir.path(), Some("a\n"), None, None);
        let out = merge_files(&base, &local, &remote).unwrap();
        assert!(out.conflicts.is_empty());
        assert_eq!(out.content, None);
    }
}
