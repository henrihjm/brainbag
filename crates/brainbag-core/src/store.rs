//! Loading the note store: a plain Markdown folder on disk (the external
//! basic-memory store — the engine reads and writes files, it never becomes
//! the store).

use std::path::{Path, PathBuf};

use crate::index::Index;
use crate::note::parse_note;

/// Why a store could not be loaded.
#[derive(Debug)]
pub enum StoreError {
    /// The store root does not exist — the dashboard shows its setup screen
    /// with the resolved path.
    NotFound(PathBuf),
    /// The store root exists but is not a directory.
    NotADirectory(PathBuf),
    /// Walking the store failed (permissions, IO).
    Walk(std::io::Error),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotFound(path) => write!(f, "store not found: {}", path.display()),
            Self::NotADirectory(path) => {
                write!(f, "store is not a directory: {}", path.display())
            }
            Self::Walk(err) => write!(f, "walking store failed: {err}"),
        }
    }
}

impl std::error::Error for StoreError {}

/// A file the loader could not read (kept, not swallowed — the dashboard
/// surfaces these alongside health findings).
#[derive(Debug, Clone, PartialEq)]
pub struct Skipped {
    pub path: PathBuf,
    pub reason: String,
}

/// The result of loading a store: the index plus files that were skipped.
#[derive(Debug)]
pub struct LoadOutcome {
    pub index: Index,
    pub skipped: Vec<Skipped>,
}

/// Directories that never contain notes.
const SKIP_DIRS: [&str; 3] = [".git", ".obsidian", ".trash"];

/// Walk `root` recursively, parse every `.md` file, and build the index.
pub fn load_store(root: &Path) -> Result<LoadOutcome, StoreError> {
    if !root.exists() {
        return Err(StoreError::NotFound(root.to_path_buf()));
    }
    if !root.is_dir() {
        return Err(StoreError::NotADirectory(root.to_path_buf()));
    }

    let mut paths: Vec<PathBuf> = Vec::new();
    let walker = walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| {
            // Skip hidden directories like .git/.obsidian/.trash entirely.
            entry.file_name().to_str().is_none_or(|name| {
                !(entry.depth() > 0 && name.starts_with('.') && SKIP_DIRS.contains(&name))
            })
        });
    for entry in walker {
        let entry =
            entry.map_err(|err| StoreError::Walk(std::io::Error::other(err.to_string())))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let is_md = entry
            .path()
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("md"));
        if is_md {
            paths.push(entry.into_path());
        }
    }
    paths.sort();

    let mut notes = Vec::with_capacity(paths.len());
    let mut skipped = Vec::new();
    for path in &paths {
        let rel = path.strip_prefix(root).unwrap_or(path).to_path_buf();
        let mtime = match path.metadata().and_then(|m| m.modified()) {
            Ok(mtime) => mtime,
            Err(err) => {
                skipped.push(Skipped {
                    path: rel,
                    reason: format!("stat failed: {err}"),
                });
                continue;
            }
        };
        match std::fs::read_to_string(path) {
            Ok(raw) => notes.push(parse_note(rel, &raw, mtime)),
            Err(err) => skipped.push(Skipped {
                path: rel,
                reason: format!("unreadable: {err}"),
            }),
        }
    }

    Ok(LoadOutcome {
        index: Index::build(notes),
        skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal on-disk store: one note in a subfolder.
    fn temp_store() -> std::path::PathBuf {
        let root = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir_all(root.path().join("notes/.obsidian")).expect("dirs");
        std::fs::write(
            root.path().join("notes/coffee.md"),
            "---\ntitle: Coffee\n---\n\nPour over.\n",
        )
        .expect("write note");
        std::fs::write(
            root.path().join("notes/.obsidian/config.json"),
            "{\"ignored\": true}",
        )
        .expect("write ignored file");
        root.keep()
    }

    #[test]
    fn loads_markdown_files_and_skips_hidden_dirs() {
        let root = temp_store();
        let outcome = load_store(&root.join("notes")).expect("store loads");
        assert_eq!(outcome.index.len(), 1);
        assert!(outcome.skipped.is_empty());
        let note = &outcome.index.all()[0];
        assert_eq!(note.title, "Coffee");
        assert_eq!(note.path, PathBuf::from("coffee.md"));
    }

    #[test]
    fn missing_store_reports_not_found() {
        let err = load_store(Path::new("/nonexistent/store/path")).unwrap_err();
        assert!(matches!(err, StoreError::NotFound(_)));
    }
}
