//! The store scan: a read-only walk gathering the `*.md` notes under the
//! store root.
//!
//! Scope: regular files with a lowercase `.md` extension. Dot-entries (files
//! and directories alike — a hidden file is not a note) are out of scope, a
//! spec decision that is reversible at v2 without touching engine behavior;
//! so are symlinks and specials, which the engine's own writer never produces
//! and a scan that follows links cannot promise terminates.

use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};

use crate::engine::note::{parse_note, Note, UnparseableNote};

/// A store that cannot be walked — lint's tool-error (exit 2) case.
#[derive(Debug)]
pub struct StoreError {
    pub path: PathBuf,
    pub source: std::io::Error,
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "cannot read store path {}: {}",
            self.path.display(),
            self.source
        )
    }
}

/// A scanned file: parsed, or unparseable and awaiting the `frontmatter.parse`
/// rule's verdict.
pub enum ScannedNote {
    Parsed(Note),
    Unparseable(UnparseableNote),
}

/// One scanned store, in walk order.
pub struct Store {
    notes: Vec<ScannedNote>,
}

impl Store {
    /// Walks the store root recursively. Reads only — nothing under the store
    /// is written, touched, or renamed.
    pub fn scan(root: &Path) -> Result<Self, StoreError> {
        let mut notes = Vec::new();
        scan_dir(root, Path::new(""), &mut notes)?;
        Ok(Store { notes })
    }

    /// The parsed notes, in walk order.
    pub fn parsed(&self) -> impl Iterator<Item = &Note> {
        self.notes.iter().filter_map(|scanned| match scanned {
            ScannedNote::Parsed(note) => Some(note),
            ScannedNote::Unparseable(_) => None,
        })
    }

    /// The unparseable notes, in walk order.
    pub fn unparseable(&self) -> impl Iterator<Item = &UnparseableNote> {
        self.notes.iter().filter_map(|scanned| match scanned {
            ScannedNote::Unparseable(note) => Some(note),
            ScannedNote::Parsed(_) => None,
        })
    }

    /// How many files the scan considered notes (parsed or not).
    pub fn notes_scanned(&self) -> usize {
        self.notes.len()
    }
}

fn scan_dir(root: &Path, relative: &Path, notes: &mut Vec<ScannedNote>) -> Result<(), StoreError> {
    let absolute = if relative.as_os_str().is_empty() {
        root.to_path_buf()
    } else {
        root.join(relative)
    };
    let entries = fs::read_dir(&absolute).map_err(|source| StoreError {
        path: absolute.clone(),
        source,
    })?;
    let mut paths: Vec<PathBuf> = entries
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<Result<_, _>>()
        .map_err(|source| StoreError {
            path: absolute.clone(),
            source,
        })?;
    paths.sort();
    for path in paths {
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        if name.starts_with('.') {
            continue; // hidden entries are out of scope, files and directories alike
        }
        let file_type = fs::symlink_metadata(&path)
            .map_err(|source| StoreError {
                path: path.clone(),
                source,
            })?
            .file_type();
        if file_type.is_dir() {
            scan_dir(root, &relative.join(&name), notes)?;
        } else if file_type.is_file() && Path::new(&name).extension() == Some(OsStr::new("md")) {
            let bytes = fs::read(&path).map_err(|source| StoreError {
                path: path.clone(),
                source,
            })?;
            // Findings cite POSIX-style relative paths.
            let display_path = relative.join(&name).to_string_lossy().replace('\\', "/");
            notes.push(match parse_note(display_path, &bytes) {
                Ok(note) => ScannedNote::Parsed(note),
                Err(unparseable) => ScannedNote::Unparseable(unparseable),
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::Store;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    fn scratch() -> PathBuf {
        static SERIAL: AtomicU64 = AtomicU64::new(0);
        let serial = SERIAL.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "brainbag-store-walk-{}-{serial}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).expect("create scratch");
        path
    }

    #[test]
    fn scan_scope_is_md_files_outside_dot_entries() {
        let root = scratch();
        fs::write(root.join("a.md"), "---\ntitle: A\n---\n").unwrap();
        fs::write(root.join("b.txt"), "not a note").unwrap();
        fs::write(root.join(".hidden.md"), "dot file").unwrap();
        fs::create_dir_all(root.join("sub/deep")).unwrap();
        fs::write(root.join("sub/c.md"), "---\ntitle: C\n---\n").unwrap();
        fs::create_dir_all(root.join(".obsidian")).unwrap();
        fs::write(root.join(".obsidian/d.md"), "in dot dir").unwrap();

        let store = Store::scan(&root).expect("scan scratch store");
        let mut paths: Vec<&str> = store.parsed().map(|note| note.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, ["a.md", "sub/c.md"]);
        assert_eq!(store.notes_scanned(), 2);

        fs::remove_dir_all(&root).unwrap();
    }
}
