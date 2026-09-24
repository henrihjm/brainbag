//! The store adapter — the only door between engine code and the store.
//!
//! The store is a folder of plain Markdown files: default `~/basic-memory`,
//! living outside any repo (the store is not versioned here, and repo-relative
//! defaults are forbidden by the root `AGENTS.md`). basic-memory itself keeps
//! a SQLite index that can drift from the files — that is why
//! `basic-memory doctor` exists — so the engine reads the files directly and
//! trusts nothing else.
//!
//! The path resolves explicit argument first, then the `BRAINBAG_STORE_PATH`
//! environment variable, then `~/basic-memory`. An explicit relative path is
//! the caller's choice; the defaults are never repo-relative.
//!
//! Nothing here imports the AGPL `basic_memory` Python package.

use std::path::{Path, PathBuf};

use super::note::{self, Note};

/// The environment variable that points the engine at a store root.
pub const STORE_PATH_ENV: &str = "BRAINBAG_STORE_PATH";

/// Why opening or scanning a store failed.
#[derive(Debug)]
pub enum StoreError {
    /// No path could be resolved: no explicit argument, no
    /// `BRAINBAG_STORE_PATH`, and `$HOME` is unset.
    Unresolved,
    /// The resolved store path is missing or not a readable directory.
    Unreadable {
        path: PathBuf,
        source: std::io::Error,
    },
    /// A note file failed to parse. The scan fails loudly, naming the file: a
    /// note the engine cannot read would silently drop candidates and
    /// matches, and upstream grammar changes must surface as failures, not
    /// silent bad links.
    Parse {
        path: String,
        error: note::ParseError,
    },
    /// Reading the store tree failed.
    Io {
        path: PathBuf,
        source: std::io::Error,
    },
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unresolved => write!(
                f,
                "no store path: pass one explicitly, set {STORE_PATH_ENV}, or set $HOME"
            ),
            Self::Unreadable { path, source } => {
                write!(f, "cannot read store path {}: {source}", path.display())
            }
            Self::Parse { path, error } => write!(f, "cannot parse note {path}: {error}"),
            Self::Io { path, source } => write!(f, "cannot read {}: {source}", path.display()),
        }
    }
}

impl std::error::Error for StoreError {}

/// A store root opened for scanning. The engine never writes through this
/// adapter; the later accept applier is the only writer.
#[derive(Debug, Clone)]
pub struct Store {
    root: PathBuf,
}

impl Store {
    /// Open the store at the explicit path, else `BRAINBAG_STORE_PATH`, else
    /// `~/basic-memory`. Fails loudly when the resolved path is not a
    /// readable directory.
    pub fn open(explicit: Option<&Path>) -> Result<Store, StoreError> {
        let root = explicit
            .map(Path::to_path_buf)
            .or_else(env_store_path)
            .or_else(home_store_path)
            .ok_or(StoreError::Unresolved)?;
        // read_dir is the honest readability check: the path exists, is a
        // directory, and opens.
        std::fs::read_dir(&root).map_err(|source| StoreError::Unreadable {
            path: root.clone(),
            source,
        })?;
        Ok(Store { root })
    }

    /// The resolved store root.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Read every Markdown note under the root, sorted by path for a
    /// deterministic snapshot. Hidden directories (`.git`, `.obsidian`, the
    /// engine's own `.brainbag` decisions log) are skipped, as is anything
    /// that is not a `.md` file.
    pub fn scan(&self) -> Result<Vec<Note>, StoreError> {
        let mut files = Vec::new();
        collect_markdown(&self.root, &mut files)?;
        files.sort();
        let mut notes = Vec::with_capacity(files.len());
        for file in &files {
            let relative = relative_path(&self.root, file);
            let raw = std::fs::read_to_string(file).map_err(|source| StoreError::Io {
                path: file.clone(),
                source,
            })?;
            let note = note::parse(&relative, &raw).map_err(|error| StoreError::Parse {
                path: relative.clone(),
                error,
            })?;
            notes.push(note);
        }
        Ok(notes)
    }
}

/// `BRAINBAG_STORE_PATH`, when set to a non-empty value.
fn env_store_path() -> Option<PathBuf> {
    std::env::var(STORE_PATH_ENV)
        .ok()
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// The canonical default store location.
fn home_store_path() -> Option<PathBuf> {
    match std::env::var("HOME") {
        Ok(home) if !home.is_empty() => Some(Path::new(&home).join("basic-memory")),
        _ => None,
    }
}

/// Recursively collect `.md` file paths under `dir`, skipping hidden
/// directories. Symlinks are not followed — deterministic and loop-safe.
fn collect_markdown(dir: &Path, out: &mut Vec<PathBuf>) -> Result<(), StoreError> {
    let entries = std::fs::read_dir(dir).map_err(|source| StoreError::Io {
        path: dir.to_path_buf(),
        source,
    })?;
    for entry in entries {
        let entry = entry.map_err(|source| StoreError::Io {
            path: dir.to_path_buf(),
            source,
        })?;
        let path = entry.path();
        let file_type = entry.file_type().map_err(|source| StoreError::Io {
            path: path.clone(),
            source,
        })?;
        if file_type.is_dir() {
            // Hidden trees are not store content — and `.brainbag/` holds the
            // engine's own decisions log.
            if entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            collect_markdown(&path, out)?;
        } else if file_type.is_file() && path.extension().is_some_and(|e| e == "md") {
            out.push(path);
        }
    }
    Ok(())
}

/// The store-relative path of a file, `/`-separated so identities are stable
/// across machines and platforms.
fn relative_path(root: &Path, file: &Path) -> String {
    file.strip_prefix(root)
        .unwrap_or(file)
        .components()
        .map(|component| component.as_os_str().to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh temp directory (removed first, so reruns start clean).
    fn temp_dir(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).expect("create temp dir");
        path
    }

    fn write_note(path: &Path, contents: &str) {
        std::fs::create_dir_all(path.parent().expect("parent")).expect("create parents");
        std::fs::write(path, contents).expect("write note");
    }

    const NOTE: &str = "---\ntitle: A Note\npermalink: a-note\n---\n\n- [decision] something\n";

    #[test]
    fn open_with_explicit_path_and_scan_finds_md_files_sorted() {
        let root = temp_dir("brainbag-store-scan");
        write_note(&root.join("b.md"), NOTE);
        write_note(&root.join("a.md"), NOTE);
        write_note(&root.join("nested/deep/c.md"), NOTE);
        write_note(&root.join("not-a-note.txt"), "skip");
        write_note(&root.join(".brainbag/decisions.jsonl"), "skip");
        write_note(&root.join(".obsidian/config.json"), "skip");

        let notes = Store::open(Some(&root))
            .expect("opens")
            .scan()
            .expect("scans");
        let paths: Vec<&str> = notes.iter().map(|n| n.path.as_str()).collect();
        assert_eq!(paths, ["a.md", "b.md", "nested/deep/c.md"]);
        // Paths are store-relative and `/`-separated; content parses.
        assert_eq!(notes[0].reference().title, "A Note");
        assert_eq!(notes[0].observations.len(), 1);
    }

    #[test]
    fn scan_round_trips_the_note_bytes() {
        let root = temp_dir("brainbag-store-bytes");
        write_note(&root.join("n.md"), NOTE);
        let notes = Store::open(Some(&root))
            .expect("opens")
            .scan()
            .expect("scans");
        assert_eq!(notes[0].raw.render(&notes[0].raw.body), NOTE);
    }

    #[test]
    fn scan_fails_loudly_naming_the_unparseable_note() {
        let root = temp_dir("brainbag-store-parse-error");
        write_note(&root.join("good.md"), NOTE);
        write_note(
            &root.join("broken.md"),
            "---\npermalink: {unclosed\n---\nbody\n",
        );
        let error = Store::open(Some(&root))
            .expect("opens")
            .scan()
            .expect_err("scan must fail loudly");
        match error {
            StoreError::Parse { path, .. } => assert_eq!(path, "broken.md"),
            other => panic!("expected a parse error, got {other:?}"),
        }
    }

    #[test]
    fn open_on_missing_path_is_unreadable() {
        let error =
            Store::open(Some(Path::new("/nonexistent/brainbag-store"))).expect_err("must fail");
        assert!(matches!(error, StoreError::Unreadable { .. }));
        assert!(error.to_string().contains("/nonexistent/brainbag-store"));
    }

    /// Env vars are process-global; serialize the test that mutates them.
    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn env_var_overrides_the_default() {
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let root = temp_dir("brainbag-store-env");
        write_note(&root.join("n.md"), NOTE);
        // $HOME/basic-memory would win if the env var were ignored; the env
        // var must win outright.
        std::env::set_var("HOME", "/nonexistent-home-for-engine-tests");
        std::env::set_var(STORE_PATH_ENV, &root);
        let store = Store::open(None).expect("env path resolves");
        assert_eq!(store.root(), root);
        assert_eq!(store.scan().expect("scans").len(), 1);
        std::env::remove_var(STORE_PATH_ENV);
        std::env::remove_var("HOME");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn display_messages_name_the_fix() {
        let error = StoreError::Unresolved;
        assert!(error.to_string().contains(STORE_PATH_ENV));
    }
}
